"""RaspberryMike Deploy — Windows desktop tool for Pi deployment and remote admin."""

from __future__ import annotations

import asyncio
import posixpath
import shlex
import threading
from pathlib import Path

import flet as ft
from openai import OpenAI

from config_store import DeployConfig, ServiceEntry, get_cached_password, load_config, save_config
from llm_sysadmin import natural_language_to_commands
from ssh_client import (
    connect_ssh,
    run_remote,
    scp_get_file,
    scp_put_file,
    upload_folder_sftp,
)


DEFAULT_MODEL = "gpt-4o-mini"


class DeployApp:
    def __init__(self, page: ft.Page):
        self.page = page
        self.cfg = load_config()
        self.password_field = ft.TextField(
            label="SSH password",
            password=True,
            can_reveal_password=True,
            width=360,
        )
        cached = get_cached_password(self.cfg)
        if cached:
            self.password_field.value = cached

        self.host = ft.TextField(label="Host / IP", value=self.cfg.host, width=360)
        self.port = ft.TextField(label="Port", value=str(self.cfg.port), width=120)
        self.username = ft.TextField(label="Username", value=self.cfg.username, width=200)
        self.key_path = ft.TextField(label="SSH private key path (optional)", value=self.cfg.key_path)
        self.remote_path = ft.TextField(
            label="Remote project path",
            value=self.cfg.remote_base_path,
        )
        self.local_root = ft.TextField(
            label="Local RaspberryMike folder",
            value=self.cfg.local_project_root or str(Path(__file__).resolve().parent.parent),
            expand=True,
        )
        self.use_password = ft.Switch(label="Use password auth", value=self.cfg.use_password)
        self.openai_key = ft.TextField(
            label="OpenAI API key",
            password=True,
            can_reveal_password=True,
            value=self.cfg.openai_api_key,
        )
        self.model = ft.TextField(label="OpenAI model", value=DEFAULT_MODEL, width=360)
        self.log_box = ft.TextField(
            label="Output",
            multiline=True,
            min_lines=10,
            max_lines=16,
            read_only=True,
            height=260,
        )
        self.sysadmin_input = ft.TextField(
            label="Ask the Pi sysadmin (plain English)",
            multiline=True,
            min_lines=3,
            max_lines=6,
            height=100,
        )
        self.services_column = ft.Column(spacing=8)
        self._rebuild_services_ui()

        self.upload_remote = ft.TextField(label="Remote path", value="/home/pi/")
        self.download_remote = ft.TextField(label="Remote path", value="/home/pi/morgan/data/app.db")
        self.local_upload = ft.TextField(label="Local file to upload", expand=True)
        self.local_download = ft.TextField(label="Local save path", expand=True)

        page.title = "RaspberryMike Deploy"
        page.theme_mode = ft.ThemeMode.LIGHT
        page.padding = 0
        page.scroll = ft.ScrollMode.AUTO
        page.appbar = ft.AppBar(
            title=ft.Text("RaspberryMike — Pi deploy & control", weight=ft.FontWeight.W_600),
            bgcolor=ft.Colors.SURFACE_CONTAINER_HIGHEST,
        )
        page.add(
            ft.SafeArea(
                expand=True,
                content=ft.Container(
                    padding=24,
                    expand=True,
                    content=self._build_layout(),
                ),
            )
        )

    def _rebuild_services_ui(self) -> None:
        self.services_column.controls.clear()
        for svc in self.cfg.services:
            row = ft.Row(
                [
                    ft.Text(f"{svc.name}", width=200, weight=ft.FontWeight.W_500),
                    ft.Text(svc.systemd_unit, expand=True, opacity=0.7),
                    ft.Button(
                        content="Start",
                        on_click=lambda e, u=svc.systemd_unit: self._service_action(u, "start"),
                    ),
                    ft.OutlinedButton(
                        content="Stop",
                        on_click=lambda e, u=svc.systemd_unit: self._service_action(u, "stop"),
                    ),
                    ft.OutlinedButton(
                        content="Restart",
                        on_click=lambda e, u=svc.systemd_unit: self._service_action(u, "restart"),
                    ),
                ],
                alignment=ft.MainAxisAlignment.START,
            )
            self.services_column.controls.append(row)

    def _log(self, msg: str) -> None:
        """Append to the output log; safe to call from worker threads (Flet 0.8x)."""

        def apply():
            cur = self.log_box.value or ""
            self.log_box.value = (cur + "\n" + msg).strip()
            self.page.update()

        loop = getattr(self.page, "loop", None)
        if loop is None:
            apply()
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is loop:
            apply()
        else:
            loop.call_soon_threadsafe(apply)

    def _run_bg(self, fn) -> None:
        """Run blocking work off the UI thread in a Flet-managed executor when available."""
        run_thread = getattr(self.page, "run_thread", None)
        if callable(run_thread):
            run_thread(fn)
        else:
            threading.Thread(target=fn, daemon=True).start()

    def _read_cfg_from_form(self) -> tuple[DeployConfig, str | None]:
        pw = self.password_field.value or None
        services = list(self.cfg.services)
        cfg = DeployConfig(
            host=self.host.value.strip(),
            port=int(self.port.value.strip() or "22"),
            username=self.username.value.strip(),
            use_password=self.use_password.value,
            key_path=self.key_path.value.strip(),
            remote_base_path=self.remote_path.value.strip() or "/home/pi/morgan",
            openai_api_key=self.openai_key.value.strip(),
            local_project_root=self.local_root.value.strip(),
            services=services,
        )
        return cfg, pw

    def _save_clicked(self, _):
        cfg, pw = self._read_cfg_from_form()
        save_config(cfg, password=pw if cfg.use_password else "")
        self.cfg = cfg
        self._log("Settings saved.")

    def _connect_client(self):
        cfg, _ = self._read_cfg_from_form()
        password = None
        if cfg.use_password:
            password = self.password_field.value or get_cached_password(cfg)
        return connect_ssh(
            cfg.host,
            cfg.port,
            cfg.username,
            password=password,
            key_path=cfg.key_path or None,
        )

    def _service_action(self, unit: str, action: str, _=None):
        def worker():
            try:
                client = self._connect_client()
                cmd = f"sudo systemctl {action} {unit} && sudo systemctl is-active {unit}"
                code, out, err = run_remote(client, cmd, self._log)
                client.close()
                self._log(f"exit {code}")
            except Exception as ex:
                self._log(str(ex))

        self._run_bg(worker)

    def _reboot(self, _):
        def worker():
            try:
                c = self._connect_client()
                run_remote(c, "sudo shutdown -r +1 'Reboot requested from RaspberryMike Deploy'", self._log)
                c.close()
            except Exception as ex:
                self._log(str(ex))

        self._run_bg(worker)

    def _shutdown(self, _):
        def worker():
            try:
                c = self._connect_client()
                run_remote(c, "sudo shutdown -h +1 'Shutdown requested from RaspberryMike Deploy'", self._log)
                c.close()
            except Exception as ex:
                self._log(str(ex))

        self._run_bg(worker)

    def _deploy(self, _):
        self._log("Starting deploy (upload + remote install; can take several minutes)…")

        def worker():
            try:
                cfg, _ = self._read_cfg_from_form()
                local = Path(cfg.local_project_root)
                if not local.is_dir():
                    self._log("Local project folder does not exist.")
                    return
                client = self._connect_client()
                remote = cfg.remote_base_path.rstrip("/")
                self._log(f"Uploading project to {remote} ...")
                remote_abs = upload_folder_sftp(client, local, remote, self._log)
                self._log(f"Remote deploy path: {remote_abs}")
                pi_platform = posixpath.join(remote_abs, "pi-platform")
                script = (
                    f"cd {shlex.quote(pi_platform)} && "
                    "sudo DEBIAN_FRONTEND=noninteractive apt-get install -y libportaudio2 libsndfile1 i2c-tools && "
                    "( command -v raspi-config >/dev/null 2>&1 && sudo raspi-config nonint do_i2c 0 ) || true && "
                    "( sudo modprobe w1-gpio gpiopin=4 2>/dev/null; sudo modprobe w1-therm 2>/dev/null; true ) && "
                    "python3 -m venv .venv && "
                    ". .venv/bin/activate && "
                    "pip install --upgrade pip && "
                    "pip uninstall -y bme280 2>/dev/null || true && "
                    "pip install -r requirements.txt && "
                    "python3 -c \"from pathlib import Path; p=Path('scripts/build_frontend.sh'); b=p.read_bytes(); p.write_bytes(b.replace(bytes([13,10]),bytes([10])).replace(bytes([13]),bytes([10])))\" && "
                    "bash scripts/build_frontend.sh && "
                    "sudo cp deploy/morgan-web.service /etc/systemd/system/ && "
                    "sudo systemctl daemon-reload && "
                    "sudo systemctl enable morgan-web.service && "
                    "sudo systemctl restart morgan-web.service && "
                    "sudo systemctl is-active morgan-web.service"
                )
                remote_cmd = f"bash -lc {shlex.quote(script)}"
                code, out, err = run_remote(client, remote_cmd, self._log)
                self._log(f"Deploy finished with exit code {code}")
                client.close()
            except Exception as ex:
                self._log(str(ex))

        self._run_bg(worker)

    def _test_ssh(self, _):
        self._log("Testing SSH connection…")

        def worker():
            try:
                c = self._connect_client()
                run_remote(c, "uname -a && uptime", self._log)
                c.close()
                self._log("SSH test finished.")
            except Exception as ex:
                self._log(str(ex))

        self._run_bg(worker)

    def _sysadmin_run(self, _):
        self._log("Asking OpenAI for a command plan…")

        def worker():
            try:
                cfg, _ = self._read_cfg_from_form()
                if not cfg.openai_api_key:
                    self._log("Set an OpenAI API key first.")
                    return
                oai = OpenAI(api_key=cfg.openai_api_key)
                model = self.model.value.strip() or DEFAULT_MODEL
                explanation, commands = natural_language_to_commands(
                    oai, model, self.sysadmin_input.value or ""
                )
                self._log(explanation)
                if not commands:
                    return
                client = self._connect_client()
                for cmd in commands:
                    full = f"bash -lc {shlex.quote(cmd)}"
                    code, out, err = run_remote(client, full, self._log)
                    self._log(f"exit {code}")
                client.close()
            except Exception as ex:
                self._log(str(ex))

        self._run_bg(worker)

    async def _pick_upload_file(self, _):
        files = await ft.FilePicker().pick_files(allow_multiple=False)
        if files:
            f0 = files[0]
            self.local_upload.value = getattr(f0, "path", None) or f0.name or ""
            self.page.update()

    async def _pick_download_dest(self, _):
        path = await ft.FilePicker().save_file()
        if path:
            self.local_download.value = path
            self.page.update()

    async def _pick_local_root(self, _):
        path = await ft.FilePicker().get_directory_path()
        if path:
            self.local_root.value = path
            self.page.update()

    def _scp_upload(self, _):
        def worker():
            try:
                lp = Path(self.local_upload.value.strip())
                rp = self.upload_remote.value.strip()
                c = self._connect_client()
                scp_put_file(c, lp, rp, self._log)
                c.close()
            except Exception as ex:
                self._log(str(ex))

        self._run_bg(worker)

    def _scp_download(self, _):
        def worker():
            try:
                rp = self.download_remote.value.strip()
                lp = Path(self.local_download.value.strip())
                c = self._connect_client()
                scp_get_file(c, rp, lp, self._log)
                c.close()
            except Exception as ex:
                self._log(str(ex))

        self._run_bg(worker)

    def _add_service_ui(self, _):
        unit_field = ft.TextField(label="systemd unit", hint_text="myservice.service")
        name_field = ft.TextField(label="Display name")

        def on_add(ev):
            unit = unit_field.value.strip()
            name = name_field.value.strip() or unit
            if not unit:
                return
            sid = unit.replace(".service", "")
            self.cfg.services.append(ServiceEntry(id=sid, name=name, systemd_unit=unit))
            cfg, pw = self._read_cfg_from_form()
            save_config(cfg, password=pw if cfg.use_password else None)
            self.cfg = cfg
            self._rebuild_services_ui()
            dlg.open = False
            self.page.update()

        def on_cancel(_):
            dlg.open = False
            self.page.update()

        dlg = ft.AlertDialog(
            title=ft.Text("Add service"),
            content=ft.Column([name_field, unit_field], tight=True),
            actions=[
                ft.TextButton(content="Cancel", on_click=on_cancel),
                ft.FilledButton(content="Add", on_click=on_add),
            ],
        )
        self.page.dialog = dlg
        dlg.open = True
        self.page.update()

    def _build_layout(self) -> ft.Control:
        return ft.ListView(
            expand=True,
            spacing=12,
            padding=0,
            controls=[
                ft.Text("Connection", theme_style=ft.TextThemeStyle.TITLE_MEDIUM),
                ft.Row([self.host, self.port, self.username], wrap=True),
                ft.Row([self.use_password, self.password_field], wrap=True),
                self.key_path,
                self.remote_path,
                ft.Text(
                    "Use a folder your SSH user can write (e.g. ~/morgan). "
                    "/home/pi/... only works when logged in as user pi.",
                    size=12,
                    opacity=0.7,
                ),
                ft.Row(
                    [
                        self.local_root,
                        ft.OutlinedButton(content="Browse…", on_click=self._pick_local_root),
                    ],
                ),
                ft.Row(
                    [
                        ft.FilledButton(content="Save settings", on_click=self._save_clicked),
                        ft.Button(content="Test SSH", on_click=self._test_ssh),
                    ],
                    spacing=12,
                ),
                ft.Divider(),
                ft.Text("OpenAI (remote sysadmin)", theme_style=ft.TextThemeStyle.TITLE_MEDIUM),
                self.openai_key,
                self.model,
                ft.Divider(),
                ft.Text("Deploy", theme_style=ft.TextThemeStyle.TITLE_MEDIUM),
                ft.Row(
                    [
                        ft.FilledButton(
                            content="Deploy project (upload + install + restart)",
                            on_click=self._deploy,
                        ),
                    ],
                ),
                ft.Text(
                    "Deploy uploads the selected local folder to the remote path, installs `pi-platform` "
                    "dependencies in a venv, builds the web UI, installs/starts `morgan-web.service`.",
                    size=12,
                    opacity=0.75,
                ),
                ft.Divider(),
                ft.Text("SCP file transfer", theme_style=ft.TextThemeStyle.TITLE_MEDIUM),
                ft.Row([self.local_upload, ft.OutlinedButton(content="Pick file", on_click=self._pick_upload_file)]),
                self.upload_remote,
                ft.Button(content="Upload file", on_click=self._scp_upload),
                self.download_remote,
                ft.Row(
                    [self.local_download, ft.OutlinedButton(content="Pick save path", on_click=self._pick_download_dest)],
                ),
                ft.Button(content="Download file", on_click=self._scp_download),
                ft.Divider(),
                ft.Text("Services on Pi", theme_style=ft.TextThemeStyle.TITLE_MEDIUM),
                self.services_column,
                ft.OutlinedButton(content="Add service button…", on_click=self._add_service_ui),
                ft.Row(
                    [
                        ft.Button(
                            content="Reboot Pi (1 min delay)",
                            bgcolor=ft.Colors.ERROR_CONTAINER,
                            color=ft.Colors.ON_ERROR_CONTAINER,
                            on_click=self._reboot,
                        ),
                        ft.OutlinedButton(content="Shut down Pi (1 min delay)", on_click=self._shutdown),
                    ],
                    spacing=12,
                ),
                ft.Divider(),
                ft.Text("LLM sysadmin", theme_style=ft.TextThemeStyle.TITLE_MEDIUM),
                self.sysadmin_input,
                ft.Button(content="Plan & run commands", on_click=self._sysadmin_run),
                ft.Divider(),
                self.log_box,
            ],
        )


def main():
    def on_ready(page: ft.Page):
        DeployApp(page)

    ft.run(on_ready)


if __name__ == "__main__":
    main()

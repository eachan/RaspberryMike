export type DemoProperty = {
  id: string;
  addressLine: string;
  city: string;
  state: string;
  zip: string;
  salesforcePropertyId: string;
};

export const DEMO_PROPERTIES: DemoProperty[] = [
  {
    id: "prop-maple-4421",
    addressLine: "4421 Maple Ridge Drive",
    city: "Austin",
    state: "TX",
    zip: "78731",
    salesforcePropertyId: "SF-PROP-008421",
  },
  {
    id: "prop-cedar-118",
    addressLine: "118 Cedar Hollow Ln",
    city: "Round Rock",
    state: "TX",
    zip: "78664",
    salesforcePropertyId: "SF-PROP-008502",
  },
  {
    id: "prop-oak-903",
    addressLine: "903 Oak Terrace",
    city: "Austin",
    state: "TX",
    zip: "78745",
    salesforcePropertyId: "SF-PROP-008611",
  },
];

export function getProperty(id: string): DemoProperty | undefined {
  return DEMO_PROPERTIES.find((p) => p.id === id);
}

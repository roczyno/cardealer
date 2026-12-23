import { z } from "zod";

/**
 * Ghana's 16 regions, each with the cities and towns a Location may name. The lists are the
 * regional capital plus other large towns; extend them here (the API and web read only this).
 */
export const GHANA_REGIONS = {
  AHAFO: { name: "Ahafo", cities: ["Goaso", "Bechem", "Duayaw Nkwanta", "Hwidiem", "Kenyasi"] },
  ASHANTI: {
    name: "Ashanti",
    cities: ["Kumasi", "Obuasi", "Ejisu", "Konongo", "Mampong", "Bekwai", "Offinso", "Agogo"],
  },
  BONO: { name: "Bono", cities: ["Sunyani", "Berekum", "Dormaa Ahenkro", "Wenchi", "Sampa"] },
  BONO_EAST: { name: "Bono East", cities: ["Techiman", "Kintampo", "Atebubu", "Nkoranza", "Yeji"] },
  CENTRAL: {
    name: "Central",
    cities: ["Cape Coast", "Kasoa", "Winneba", "Agona Swedru", "Elmina", "Mankessim", "Saltpond", "Dunkwa-on-Offin"],
  },
  EASTERN: {
    name: "Eastern",
    cities: ["Koforidua", "Nkawkaw", "Nsawam", "Akosombo", "Somanya", "Suhum", "Akim Oda", "Kibi"],
  },
  GREATER_ACCRA: {
    name: "Greater Accra",
    cities: ["Accra", "Tema", "Ashaiman", "Madina", "Adenta", "Teshie", "Nungua", "Weija", "Dodowa", "Ada Foah"],
  },
  NORTHERN: { name: "Northern", cities: ["Tamale", "Yendi", "Savelugu", "Bimbilla", "Tolon"] },
  NORTH_EAST: { name: "North East", cities: ["Nalerigu", "Walewale", "Gambaga", "Chereponi"] },
  OTI: { name: "Oti", cities: ["Dambai", "Nkwanta", "Jasikan", "Kadjebi", "Kete Krachi"] },
  SAVANNAH: { name: "Savannah", cities: ["Damongo", "Salaga", "Bole", "Buipe"] },
  UPPER_EAST: { name: "Upper East", cities: ["Bolgatanga", "Bawku", "Navrongo", "Zebilla", "Paga"] },
  UPPER_WEST: { name: "Upper West", cities: ["Wa", "Tumu", "Lawra", "Nandom", "Jirapa"] },
  VOLTA: { name: "Volta", cities: ["Ho", "Hohoe", "Keta", "Aflao", "Kpando", "Sogakope", "Anloga"] },
  WESTERN: {
    name: "Western",
    cities: ["Sekondi-Takoradi", "Tarkwa", "Prestea", "Axim", "Shama", "Half Assini"],
  },
  WESTERN_NORTH: { name: "Western North", cities: ["Sefwi Wiawso", "Bibiani", "Enchi", "Juaboso"] },
} as const satisfies Record<string, { name: string; cities: readonly string[] }>;

export type GhanaRegion = keyof typeof GHANA_REGIONS;

export const GhanaRegionSchema = z
  .enum(Object.keys(GHANA_REGIONS) as [GhanaRegion, ...GhanaRegion[]])
  .meta({ id: "GhanaRegion", description: "One of Ghana's 16 regions" });

/** Where a Vehicle can be inspected: a region plus one of that region's cities or towns (`GHANA_REGIONS`). */
export const LocationSchema = z
  .object({
    region: GhanaRegionSchema,
    city: z.string().trim().min(1, "Choose a city or town").meta({ example: "Accra" }),
  })
  .superRefine(({ region, city }, ctx) => {
    if (!(GHANA_REGIONS[region].cities as readonly string[]).includes(city)) {
      ctx.addIssue({ code: "custom", path: ["city"], message: `Choose a city or town in ${GHANA_REGIONS[region].name}` });
    }
  })
  .meta({ id: "Location" });
export type Location = z.infer<typeof LocationSchema>;

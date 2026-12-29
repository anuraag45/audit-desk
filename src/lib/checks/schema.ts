// Check: schema (structured data). Service: SEO.
// Looks for JSON-LD (or microdata) that declares the business as a schema.org LocalBusiness
// or one of its subtypes.
//
// schema.org hierarchy, from the official vocabulary file
// https://schema.org/version/latest/schemaorg-current-https.jsonld (read 2026-12-29):
//   Thing > Organization > LocalBusiness > MedicalBusiness > Dentist | MedicalClinic | Physician ...
// Dentist is a DIRECT subtype of LocalBusiness (and of MedicalBusiness). MedicalClinic and
// Physician sit under MedicalBusiness. MedicalOrganization is NOT a LocalBusiness subtype
// (it is only an Organization), so a page that declares only that is reported as not matching.
// The list below is every descendant of LocalBusiness in that file (152 names), generated once
// from it, so a clinic marked up as Dentist, MedicalClinic, Physician, etc. all pass.
// Types are case-sensitive in schema.org, so we compare exactly.
import { attr, findAll, looksJsRendered, pageProblem, parseHtml, textOf } from "./html";
import type { CheckResult, Fetched } from "./types";
import { JS_CAVEAT } from "./types";

const LOCAL_BUSINESS_TYPES = new Set(
  [
    "AccountingService AdultEntertainment AmusementPark AnimalShelter",
    "ArchiveOrganization ArtGallery Attorney Audiology AutoBodyShop",
    "AutoDealer AutoPartsStore AutoRental AutoRepair AutoWash",
    "AutomatedTeller AutomotiveBusiness Bakery BankOrCreditUnion BarOrPub",
    "BeautySalon BedAndBreakfast BikeStore BookStore BowlingAlley Brewery",
    "CafeOrCoffeeShop Campground Casino ChildCare ClothingStore ComedyClub",
    "CommunityHealth ComputerStore ConvenienceStore CovidTestingFacility",
    "DaySpa Dentist DepartmentStore Dermatology DietNutrition Distillery",
    "DryCleaningOrLaundry Electrician ElectronicsStore Emergency",
    "EmergencyService EmploymentAgency EntertainmentBusiness ExerciseGym",
    "FastFoodRestaurant FinancialService FireStation Florist",
    "FoodEstablishment FurnitureStore GardenStore GasStation",
    "GeneralContractor Geriatric GolfCourse GovernmentOffice GroceryStore",
    "Gynecologic HVACBusiness HairSalon HardwareStore",
    "HealthAndBeautyBusiness HealthClub HobbyShop",
    "HomeAndConstructionBusiness HomeGoodsStore Hospital Hostel Hotel",
    "HousePainter IceCreamShop IndividualPhysician InsuranceAgency",
    "InternetCafe JewelryStore LegalService Library LiquorStore",
    "LocalBusiness Locksmith LodgingBusiness MedicalBusiness MedicalClinic",
    "MensClothingStore Midwifery MobilePhoneStore Motel MotorcycleDealer",
    "MotorcycleRepair MovieRentalStore MovieTheater MovingCompany",
    "MusicStore NailSalon NightClub Notary Nursing Obstetric",
    "OfficeEquipmentStore Oncologic Ophthalmology Optician Optometric",
    "Otolaryngologic OutletStore PawnShop Pediatric PetStore Pharmacy",
    "Physician PhysiciansOffice Physiotherapy PlasticSurgery Plumber",
    "Podiatric PoliceStation PostOffice PrimaryCare ProfessionalService",
    "Psychiatric PublicHealth PublicSwimmingPool RadioStation",
    "RealEstateAgent RecyclingCenter Resort Restaurant RoofingContractor",
    "SelfStorage ShoeStore ShoppingCenter SkiResort SportingGoodsStore",
    "SportsActivityLocation SportsClub StadiumOrArena Store TattooParlor",
    "TelevisionStation TennisComplex TireShop TouristInformationCenter",
    "ToyStore TravelAgency VacationRental WholesaleStore Winery",
  ]
    .join(" ")
    .split(" "),
);

// "https://schema.org/Dentist", "http://schema.org/Dentist" and "schema:Dentist" all mean Dentist.
function shortType(t: string): string {
  return t.replace(/^(https?:\/\/schema\.org\/|schema:)/, "");
}

/** Collect every @type in a parsed JSON-LD value: arrays, @graph and nested objects. */
function collectTypes(value: unknown, out: string[], depth = 0): void {
  if (depth > 8 || value === null || typeof value !== "object") return; // depth cap: hostile nesting
  if (Array.isArray(value)) {
    for (const v of value) collectTypes(v, out, depth + 1);
    return;
  }
  const obj = value as Record<string, unknown>;
  const t = obj["@type"];
  if (typeof t === "string") out.push(shortType(t));
  else if (Array.isArray(t)) for (const x of t) if (typeof x === "string") out.push(shortType(x));
  for (const v of Object.values(obj)) collectTypes(v, out, depth + 1);
}

const REC =
  "Add JSON-LD structured data that declares the practice as a Dentist (a schema.org LocalBusiness subtype) with name, address, phone and opening hours. It helps search engines read the business details. It does not guarantee how the site appears.";

export function checkSchema(page: Fetched): CheckResult {
  const base = { id: "schema", service: "SEO" } as const;
  const problem = pageProblem(page);
  if (problem || !page.ok) {
    return { ...base, status: "unknown", evidence: `We could not check structured data because ${problem}.`, recommendation: "Re-run the audit later, or check the page by hand." };
  }
  const doc = parseHtml(page.body);

  const types: string[] = [];
  let invalid = 0;
  let blocks = 0;
  for (const s of findAll(doc, "script")) {
    if ((attr(s, "type") ?? "").trim().toLowerCase() !== "application/ld+json") continue;
    blocks++;
    try {
      collectTypes(JSON.parse(textOf(s)), types);
    } catch {
      invalid++; // strict JSON.parse, like search engines: invalid JSON-LD is ignored by them too
    }
  }
  // Microdata (itemtype="https://schema.org/Dentist") is also valid structured data.
  for (const el of findAll(doc)) {
    const it = attr(el, "itemtype");
    if (it) types.push(shortType(it.trim()));
  }

  const found = [...new Set(types)];
  const local = found.filter((t) => LOCAL_BUSINESS_TYPES.has(t));
  if (local.length > 0) {
    const note = invalid > 0 ? ` ${invalid} other JSON-LD block(s) contain invalid JSON and should be fixed.` : "";
    return { ...base, status: "pass", evidence: `Found schema.org type(s): ${local.join(", ")}.${note}`, recommendation: "Keep it up to date when address, phone or hours change." };
  }
  // Nothing matching. If the page is a script-built shell the markup may simply be added later.
  if (looksJsRendered(doc)) {
    return { ...base, status: "unknown", evidence: `LocalBusiness structured data not found by our crawler, but the page sends almost no content without JavaScript. ${JS_CAVEAT}`, recommendation: "Check the rendered page with Google's Rich Results Test." };
  }
  let evidence: string;
  if (blocks === 0 && found.length === 0) evidence = "Structured data (JSON-LD or microdata) not found by our crawler.";
  else if (invalid > 0 && found.length === 0) evidence = `${invalid} JSON-LD block(s) were found but contain invalid JSON, so no business type could be read.`;
  else evidence = `Structured data was found (${found.join(", ") || "none readable"}) but no LocalBusiness or subtype such as Dentist.`;
  return { ...base, status: "fail", evidence: `${evidence} ${JS_CAVEAT}`, recommendation: REC };
}

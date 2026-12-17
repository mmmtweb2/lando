// Additional ("secondary") Google Business Profile categories (README part 169; "GBP categories phase B").
// The pure rules: which categories to suggest, why, and the list that goes to Google. No I/O.
//
// Hard rules (owner-approved):
//   • The PRIMARY category is never changed. Only `categories.additionalCategories` is ever written.
//   • A category goes to Google only after the owner approved it, one by one, in the dashboard.
//   • Google allows at most 9 additional categories; we suggest at most 5 at a time.
//   • A suggestion is relevant or it is not shown: it comes from the curated map of the business's
//     vertical (keyed by its primary category), or from what the top nearby competitors use AND is in
//     the same family of businesses. Every suggestion carries a concrete reason.
//
// The category ids are Google's ("categories/gcid:…"). An id in this file that Google does not know is
// dropped before it is ever shown (categories:batchGet validates every id and gives the Hebrew name).

export const MAX_ADDITIONAL = 9;          // Google's limit on additionalCategories
export const MAX_SUGGESTIONS = 5;         // shown at a time
export const MIN_COMPETITORS = 2;         // "2 מתוך 3": a single competitor is not a pattern
export const COMPETITOR_POOL = 5;         // the top results we look at (after dropping the business itself)

export const CATEGORY_NAME_RE = /^categories\/gcid:[a-z0-9_]{2,80}$/;
export const isCategoryName = (v: unknown): v is string => typeof v === 'string' && CATEGORY_NAME_RE.test(v);
const g = (id: string) => `categories/gcid:${id}`;

export type Family = 'dental' | 'health' | 'beauty' | 'trades' | 'home' | 'professional' | 'fitness' | 'food' | 'creative' | 'auto';

/** One category a vertical may add. `keywords` are matched in the business's services and description. */
export interface MapEntry { gcid: string; keywords: string[]; /** so common in the vertical that no other evidence is needed */ common?: boolean }
export interface Vertical {
  key: string;
  family: Family;
  /** primary categories that put a business in this vertical */
  primaries: string[];
  /** Places API (New) type to narrow the competitor search, when one fits */
  placesType?: string;
  related: MapEntry[];
}

const e = (id: string, keywords: string[], common = false): MapEntry => ({ gcid: g(id), keywords, ...(common ? { common } : {}) });

// ── the curated map: common Israeli small-business verticals ───────────────────────────────────────
export const VERTICALS: Vertical[] = [
  {
    key: 'dental', family: 'dental', placesType: 'dentist',
    primaries: ['dentist', 'dental_clinic', 'cosmetic_dentist', 'pediatric_dentist', 'orthodontist', 'periodontist', 'endodontist', 'oral_surgeon', 'prosthodontist'].map(g),
    related: [
      e('dental_clinic', ['מרפאת שיניים', 'מרפאה'], true),
      e('dentist', ['רופא שיניים', 'רופאת שיניים'], true),
      e('cosmetic_dentist', ['אסתטיקה', 'ציפוי', 'ציפויים', 'למינייט', 'הלבנה', 'חיוך']),
      e('teeth_whitening_service', ['הלבנה', 'הלבנת שיניים']),
      e('dental_implants_periodontist', ['שתלים', 'שתל', 'השתלות']),
      e('periodontist', ['חניכיים', 'פריודונט']),
      e('orthodontist', ['יישור שיניים', 'גשר', 'קשתיות', 'אינויזליין', 'invisalign', 'אורתודונט']),
      e('pediatric_dentist', ['ילדים', 'רפואת שיניים לילדים']),
      e('endodontist', ['טיפול שורש', 'טיפולי שורש', 'אנדודונט']),
      e('oral_surgeon', ['כירורגיה', 'עקירה', 'עקירות', 'שיני בינה']),
      e('emergency_dental_service', ['חירום', 'עזרה ראשונה', '24/7']),
      e('dental_hygienist', ['שיננית', 'ניקוי אבנית', 'הסרת אבנית']),
    ],
  },
  {
    key: 'beauty', family: 'beauty', placesType: 'beauty_salon',
    primaries: ['beauty_salon', 'eyebrow_bar', 'eyelash_salon', 'nail_salon', 'beautician', 'permanent_make_up_clinic', 'make_up_artist', 'facial_spa', 'skin_care_clinic', 'waxing_hair_removal_service', 'laser_hair_removal_service', 'hair_removal_service', 'day_spa'].map(g),
    related: [
      e('beauty_salon', ['קוסמטיקה', 'טיפולי יופי', 'מכון יופי'], true),
      e('eyebrow_bar', ['גבות', 'עיצוב גבות', 'הרמת גבות', 'מיקרובליידינג']),
      e('eyelash_salon', ['ריסים', 'הרמת ריסים', 'הארכת ריסים']),
      e('nail_salon', ['ציפורניים', 'מניקור', 'פדיקור', 'לק ג\'ל', 'בניית ציפורניים']),
      e('permanent_make_up_clinic', ['איפור קבוע', 'מיקרובליידינג', 'פודרה', 'תיקון איפור קבוע']),
      e('make_up_artist', ['איפור', 'איפור כלות', 'מאפרת']),
      e('facial_spa', ['טיפול פנים', 'טיפולי פנים']),
      e('skin_care_clinic', ['טיפוח עור', 'אקנה', 'פילינג', 'עור']),
      e('waxing_hair_removal_service', ['שעווה', 'שעוות']),
      e('laser_hair_removal_service', ['הסרת שיער בלייזר', 'לייזר']),
      e('hair_removal_service', ['הסרת שיער', 'אפילציה']),
      e('electrolysis_hair_removal_service', ['אלקטרוליזה']),
      e('day_spa', ['ספא']),
      e('massage_therapist', ['עיסוי', 'עיסויים', 'מסאז\'']),
    ],
  },
  {
    key: 'hair', family: 'beauty', placesType: 'hair_salon',
    primaries: ['hair_salon', 'barber_shop', 'hairdresser', 'hair_extension_technician', 'unisex_hairdresser'].map(g),
    related: [
      e('hair_salon', ['מספרה', 'עיצוב שיער', 'תספורת', 'תספורות'], true),
      e('barber_shop', ['ברבר', 'מספרת גברים', 'זקן', 'תספורת גברים', 'פייד']),
      e('hair_extension_technician', ['תוספות שיער', 'תוספות', 'הארכת שיער']),
      e('beauty_salon', ['קוסמטיקה', 'טיפולי יופי']),
      e('make_up_artist', ['איפור', 'איפור כלות']),
      e('wig_shop', ['פאות', 'פאה']),
      e('hair_removal_service', ['הסרת שיער']),
      e('eyebrow_bar', ['גבות', 'עיצוב גבות']),
    ],
  },
  {
    key: 'plumbing', family: 'trades', placesType: 'plumber',
    primaries: ['plumber', 'drainage_service'].map(g),
    related: [
      e('plumber', ['אינסטלציה', 'אינסטלטור'], true),
      e('drainage_service', ['סתימות', 'פתיחת סתימות', 'ביוב', 'ניקוז']),
      e('water_damage_restoration_service', ['נזקי מים', 'איתור נזילות', 'רטיבות']),
      e('gas_installation_service', ['גז', 'התקנת גז']),
      e('bathroom_remodeler', ['שיפוץ אמבטיה', 'שיפוץ חדרי רחצה', 'חדר רחצה']),
      e('water_heater_installation_service', ['דוד', 'דודים', 'דוד שמש', 'החלפת דוד', 'מחמם מים']),
      e('solar_hot_water_system_supplier', ['דוד שמש', 'קולטים']),
      e('septic_system_service', ['בור ספיגה', 'ספטי']),
    ],
  },
  {
    key: 'electrician', family: 'trades', placesType: 'electrician',
    primaries: ['electrician', 'electrical_installation_service'].map(g),
    related: [
      e('electrician', ['חשמלאי', 'חשמל'], true),
      e('electrical_installation_service', ['התקנת חשמל', 'התקנות חשמל', 'לוח חשמל', 'הגדלת חיבור']),
      e('lighting_contractor', ['תאורה', 'גופי תאורה', 'התקנת תאורה']),
      e('electrical_repair_shop', ['תיקון תקלות חשמל', 'תקלות חשמל', 'קצר']),
      e('security_system_installation_service', ['מצלמות', 'אזעקה', 'אזעקות', 'מערכת אבטחה']),
      e('solar_energy_company', ['סולארי', 'סולארית', 'פאנלים', 'מערכת סולארית']),
      e('electric_vehicle_charging_station_contractor', ['עמדת טעינה', 'עמדות טעינה', 'רכב חשמלי']),
      e('air_conditioning_contractor', ['מזגן', 'מזגנים', 'מיזוג']),
    ],
  },
  {
    key: 'locksmith', family: 'trades', placesType: 'locksmith',
    primaries: ['locksmith'].map(g),
    related: [
      e('locksmith', ['מנעולן', 'מנעולים'], true),
      e('key_duplication_service', ['שכפול מפתחות', 'מפתחות']),
      e('safe_and_vault_shop', ['כספות', 'כספת']),
      e('door_supplier', ['דלתות', 'דלת', 'דלתות פלדה']),
      e('security_system_installation_service', ['מצלמות', 'אזעקה', 'מערכת אבטחה']),
      e('car_locksmith', ['פריצת רכב', 'מפתח לרכב', 'מפתחות לרכב', 'שכפול מפתח רכב']),
    ],
  },
  {
    key: 'hvac', family: 'trades',
    primaries: ['air_conditioning_contractor', 'air_conditioning_repair_service', 'hvac_contractor', 'air_conditioning_system_supplier'].map(g),
    related: [
      e('air_conditioning_contractor', ['מיזוג', 'מזגנים', 'מזגן', 'טכנאי מזגנים'], true),
      e('air_conditioning_repair_service', ['תיקון מזגנים', 'תיקון מזגן', 'תקלות במזגן']),
      e('hvac_contractor', ['מיני מרכזי', 'מיזוג מרכזי', 'vrf']),
      e('air_conditioning_system_supplier', ['מכירת מזגנים', 'מזגנים למכירה']),
      e('heating_contractor', ['חימום', 'הסקה', 'חימום תת רצפתי']),
      e('air_duct_cleaning_service', ['ניקוי מזגנים', 'ניקוי תעלות', 'ניקוי מזגן']),
      e('appliance_repair_service', ['מכשירי חשמל', 'מקרר', 'מכונת כביסה', 'מדיח']),
      e('refrigerator_repair_service', ['מקרר', 'מקררים', 'תיקון מקררים']),
    ],
  },
  {
    key: 'cleaning', family: 'home',
    primaries: ['house_cleaning_service', 'commercial_cleaning_service', 'janitorial_service', 'carpet_cleaning_service', 'window_cleaning_service', 'upholstery_cleaning_service', 'pressure_washing_service'].map(g),
    related: [
      e('house_cleaning_service', ['ניקיון בתים', 'ניקיון דירות', 'עוזרת בית', 'ניקיון לאחר שיפוץ'], true),
      e('commercial_cleaning_service', ['ניקיון משרדים', 'ניקיון מסחרי', 'ניקיון עסקים']),
      e('janitorial_service', ['אחזקת מבנים', 'ניקיון בניינים', 'חדרי מדרגות']),
      e('carpet_cleaning_service', ['שטיחים', 'ניקוי שטיחים']),
      e('upholstery_cleaning_service', ['ספות', 'ניקוי ספות', 'ריפודים', 'ניקוי ריפודים']),
      e('window_cleaning_service', ['חלונות', 'ניקוי חלונות', 'ניקוי זכוכיות']),
      e('pressure_washing_service', ['שטיפה בלחץ', 'לחץ מים', 'ניקוי חזיתות']),
      e('gutter_cleaning_service', ['מרזבים']),
    ],
  },
  {
    key: 'movers', family: 'home', placesType: 'moving_company',
    primaries: ['mover', 'moving_company', 'moving_and_storage_service'].map(g),
    related: [
      e('moving_company', ['הובלות', 'הובלה', 'מובילים'], true),
      e('mover', ['הובלות', 'הובלה'], true),
      e('moving_and_storage_service', ['אחסון', 'אחסנה', 'מחסן']),
      e('piano_moving_service', ['פסנתר', 'הובלת פסנתר']),
      e('self_storage_facility', ['אחסון', 'אחסנה', 'מחסנים']),
      e('furniture_assembly_service', ['פירוק והרכבה', 'הרכבת רהיטים', 'פירוק רהיטים']),
      e('junk_removal_service', ['פינוי', 'פינוי דירות', 'פינוי פסולת']),
      e('delivery_service', ['משלוחים', 'שליחויות']),
    ],
  },
  {
    key: 'legal', family: 'professional', placesType: 'lawyer',
    primaries: ['lawyer', 'law_firm', 'attorney', 'family_law_attorney', 'real_estate_attorney', 'criminal_justice_attorney', 'employment_attorney', 'personal_injury_attorney', 'divorce_lawyer', 'notary_public', 'estate_planning_attorney', 'immigration_attorney', 'tax_attorney', 'bankruptcy_attorney', 'labor_relations_attorney'].map(g),
    related: [
      e('law_firm', ['משרד עורכי דין', 'משרד עורכות דין'], true),
      e('lawyer', ['עורך דין', 'עורכת דין'], true),
      e('family_law_attorney', ['דיני משפחה', 'משמורת', 'מזונות', 'הסכם ממון']),
      e('divorce_lawyer', ['גירושין', 'גירושים']),
      e('real_estate_attorney', ['נדל"ן', 'מקרקעין', 'עסקאות נדל"ן', 'מכירת דירה', 'קניית דירה', 'מיסוי מקרקעין']),
      e('estate_planning_attorney', ['צוואות', 'צוואה', 'ירושות', 'ירושה', 'ייפוי כוח מתמשך']),
      e('notary_public', ['נוטריון', 'אישורים נוטריוניים', 'תרגום נוטריוני']),
      e('employment_attorney', ['דיני עבודה', 'פיטורים', 'זכויות עובדים']),
      e('criminal_justice_attorney', ['פלילי', 'משפט פלילי']),
      e('personal_injury_attorney', ['נזיקין', 'תאונות דרכים', 'רשלנות רפואית', 'פגיעות גוף']),
      e('immigration_attorney', ['הגירה', 'אזרחות', 'דרכון']),
      e('tax_attorney', ['מיסים', 'דיני מסים']),
      e('bankruptcy_attorney', ['חדלות פירעון', 'פשיטת רגל', 'הוצאה לפועל']),
    ],
  },
  {
    key: 'accounting', family: 'professional', placesType: 'accounting',
    primaries: ['accountant', 'certified_public_accountant', 'tax_preparation_service', 'bookkeeping_service', 'tax_consultant', 'payroll_service'].map(g),
    related: [
      e('accountant', ['רואה חשבון', 'רואת חשבון', 'הנהלת חשבונות'], true),
      e('certified_public_accountant', ['רואה חשבון', 'רואת חשבון']),
      e('tax_preparation_service', ['דוחות שנתיים', 'דוח שנתי', 'החזרי מס', 'החזר מס']),
      e('bookkeeping_service', ['הנהלת חשבונות', 'מנהלת חשבונות', 'מנהל חשבונות']),
      e('tax_consultant', ['יועץ מס', 'יועצת מס', 'ייעוץ מס']),
      e('payroll_service', ['שכר', 'תלושי שכר', 'חשבות שכר']),
      e('financial_consultant', ['ייעוץ פיננסי', 'ייעוץ כלכלי', 'תכנון פיננסי']),
      e('business_management_consultant', ['ייעוץ עסקי', 'ליווי עסקי', 'פתיחת עסק']),
    ],
  },
  {
    key: 'fitness', family: 'fitness', placesType: 'gym',
    primaries: ['gym', 'fitness_center', 'personal_trainer', 'yoga_studio', 'pilates_studio', 'martial_arts_school', 'boxing_gym'].map(g),
    related: [
      e('gym', ['חדר כושר', 'מכון כושר'], true),
      e('fitness_center', ['כושר', 'סטודיו לכושר', 'מכון כושר']),
      e('personal_trainer', ['אימון אישי', 'אימונים אישיים', 'מאמן אישי', 'מאמנת אישית']),
      e('pilates_studio', ['פילאטיס', 'מכשירי פילאטיס', 'רפורמר']),
      e('yoga_studio', ['יוגה']),
      e('martial_arts_school', ['קרב מגע', 'קרטה', 'ג\'ודו', 'אומנויות לחימה', 'הגנה עצמית']),
      e('boxing_gym', ['איגרוף', 'אגרוף', 'קיקבוקס']),
      e('dance_school', ['ריקוד', 'מחול', 'זומבה']),
      e('nutritionist', ['תזונה', 'ליווי תזונתי']),
    ],
  },
  {
    key: 'therapy', family: 'health',
    primaries: ['psychologist', 'psychotherapist', 'counselor', 'family_counselor', 'mental_health_clinic', 'psychiatrist', 'marriage_counselor'].map(g),
    related: [
      e('psychotherapist', ['פסיכותרפיה', 'טיפול רגשי', 'פסיכותרפיסט'], true),
      e('psychologist', ['פסיכולוג', 'פסיכולוגית', 'אבחון']),
      e('counselor', ['ייעוץ', 'יועץ', 'יועצת']),
      e('family_counselor', ['טיפול משפחתי', 'ייעוץ משפחתי', 'הדרכת הורים']),
      e('marriage_counselor', ['טיפול זוגי', 'ייעוץ זוגי']),
      e('mental_health_clinic', ['בריאות הנפש']),
      e('art_therapist', ['טיפול באומנות', 'תרפיה באומנות']),
      e('child_psychologist', ['ילדים', 'פסיכולוג ילדים', 'פסיכולוגית ילדים']),
      e('hypnotherapy_service', ['היפנוזה', 'היפנוטרפיה']),
    ],
  },
  {
    key: 'clinic', family: 'health', placesType: 'physiotherapist',
    primaries: ['physical_therapist', 'physical_therapy_clinic', 'occupational_therapist', 'speech_pathologist', 'chiropractor', 'acupuncturist', 'naturopathic_practitioner', 'alternative_medicine_practitioner', 'dietitian', 'nutritionist', 'reflexologist', 'massage_therapist', 'medical_clinic', 'doctor', 'osteopath'].map(g),
    related: [
      e('physical_therapy_clinic', ['פיזיותרפיה', 'קליניקה לפיזיותרפיה']),
      e('physical_therapist', ['פיזיותרפיה', 'פיזיותרפיסט', 'פיזיותרפיסטית']),
      e('sports_medicine_clinic', ['פציעות ספורט', 'רפואת ספורט']),
      e('occupational_therapist', ['ריפוי בעיסוק', 'מרפאה בעיסוק']),
      e('speech_pathologist', ['קלינאית תקשורת', 'קלינאי תקשורת', 'גמגום', 'דיבור']),
      e('chiropractor', ['כירופרקטיקה', 'כירופרקט', 'יישור עמוד שדרה']),
      e('osteopath', ['אוסטאופתיה', 'אוסתאופתיה']),
      e('acupuncturist', ['דיקור', 'אקופונקטורה', 'דיקור סיני']),
      e('alternative_medicine_practitioner', ['רפואה משלימה', 'רפואה אלטרנטיבית', 'נטורופתיה', 'רפואה סינית']),
      e('reflexologist', ['רפלקסולוגיה']),
      e('massage_therapist', ['עיסוי', 'עיסוי רפואי', 'עיסויים']),
      e('dietitian', ['דיאטנית', 'דיאטן', 'תזונה קלינית']),
      e('nutritionist', ['תזונה', 'ייעוץ תזונה', 'ליווי תזונתי']),
      e('medical_clinic', ['מרפאה']),
    ],
  },
  {
    key: 'food', family: 'food',
    primaries: ['caterer', 'restaurant', 'bakery', 'cake_shop', 'pastry_shop', 'kosher_restaurant', 'israeli_restaurant', 'middle_eastern_restaurant', 'pizza_restaurant', 'cafe', 'coffee_shop', 'sushi_restaurant', 'hamburger_restaurant', 'vegan_restaurant', 'vegetarian_restaurant', 'falafel_restaurant', 'shawarma_restaurant', 'meal_delivery', 'takeout_restaurant', 'barbecue_restaurant', 'personal_chef_service'].map(g),
    related: [
      e('caterer', ['קייטרינג', 'מגשי אירוח', 'אירועים']),
      e('personal_chef_service', ['שף פרטי', 'שף עד הבית', 'שף לאירועים']),
      e('event_planner', ['הפקת אירועים', 'תכנון אירועים']),
      e('meal_delivery', ['משלוחים', 'משלוח', 'משלוחי אוכל']),
      e('takeout_restaurant', ['טייק אווי', 'איסוף עצמי', 'take away']),
      e('kosher_restaurant', ['כשר', 'כשרות', 'בהשגחת', 'בד"ץ', 'למהדרין']),
      e('bakery', ['מאפייה', 'מאפים', 'לחמים', 'חלות']),
      e('cake_shop', ['עוגות', 'עוגות מעוצבות', 'עוגת יום הולדת']),
      e('pastry_shop', ['קונדיטוריה', 'עוגיות', 'קינוחים']),
      e('vegan_restaurant', ['טבעוני', 'טבעונית', 'טבעוניות']),
      e('vegetarian_restaurant', ['צמחוני', 'צמחונית']),
      e('pizza_delivery', ['פיצה במשלוח', 'משלוחי פיצה']),
      e('coffee_shop', ['קפה', 'בית קפה']),
      e('breakfast_restaurant', ['ארוחות בוקר', 'ארוחת בוקר']),
      e('barbecue_restaurant', ['מנגל', 'בשרים על האש', 'גריל']),
      e('family_restaurant', ['משפחות', 'משפחתי']),
    ],
  },
  {
    key: 'photo', family: 'creative', placesType: 'photographer',
    primaries: ['photographer', 'wedding_photographer', 'portrait_studio', 'photography_studio', 'photography_service', 'videographer', 'video_production_service', 'commercial_photographer'].map(g),
    related: [
      e('photographer', ['צלם', 'צלמת', 'צילום'], true),
      e('wedding_photographer', ['חתונות', 'צילום חתונות', 'צילום אירועים']),
      e('photography_studio', ['סטודיו', 'סטודיו לצילום']),
      e('portrait_studio', ['פורטרט', 'צילומי פורטרט', 'צילומי משפחה', 'בוק']),
      e('videographer', ['וידאו', 'צילום וידאו', 'צלם וידאו']),
      e('video_production_service', ['הפקת וידאו', 'סרטוני תדמית', 'סרטים']),
      e('commercial_photographer', ['צילום מוצרים', 'צילום מסחרי', 'צילום תדמית', 'צילום לעסקים']),
      e('aerial_photographer', ['רחפן', 'צילום אווירי']),
      e('photography_service', ['שירותי צילום']),
    ],
  },
  {
    key: 'auto', family: 'auto', placesType: 'car_repair',
    primaries: ['auto_repair_shop', 'mechanic', 'auto_body_shop', 'auto_electrical_service', 'tire_shop', 'car_repair_and_maintenance', 'oil_change_service', 'transmission_shop', 'brake_shop', 'auto_air_conditioning_service'].map(g),
    related: [
      e('auto_repair_shop', ['מוסך', 'תיקון רכב', 'תיקוני רכב'], true),
      e('mechanic', ['מכונאי', 'מכונאות', 'טיפולים']),
      e('auto_body_shop', ['פחחות', 'צבע', 'פחח', 'תיקון פחחות']),
      e('auto_electrical_service', ['חשמל רכב', 'חשמלאי רכב']),
      e('tire_shop', ['צמיגים', 'פנצ\'ר', 'פנצריה']),
      e('wheel_alignment_service', ['כיוון פרונט', 'איזון גלגלים', 'פרונט']),
      e('oil_change_service', ['החלפת שמן', 'שמן']),
      e('brake_shop', ['בלמים', 'רפידות']),
      e('transmission_shop', ['גיר', 'תיבת הילוכים']),
      e('auto_air_conditioning_service', ['מיזוג לרכב', 'מזגן לרכב', 'מילוי גז למזגן']),
      e('car_battery_store', ['מצברים', 'מצבר']),
      e('auto_glass_shop', ['שמשות', 'החלפת שמשה', 'שמשה']),
      e('towing_service', ['גרירה', 'גרר', 'שירותי דרך']),
      e('car_inspection_station', ['טסט', 'הכנה לטסט']),
      e('diesel_engine_repair_service', ['דיזל', 'משאיות']),
    ],
  },
];

/**
 * Places API (New) types (Table A) of competitors -> the Google Business Profile category they stand
 * for. Coarse on purpose: a Places type is broader than a profile category. Generic types
 * (establishment, point_of_interest, store, health…) are absent and therefore ignored.
 */
export const PLACES_TYPE_GCID: Record<string, string> = {
  dentist: g('dentist'), dental_clinic: g('dental_clinic'),
  beauty_salon: g('beauty_salon'), nail_salon: g('nail_salon'), hair_salon: g('hair_salon'), barber_shop: g('barber_shop'),
  beautician: g('beautician'), makeup_artist: g('make_up_artist'), skin_care_clinic: g('skin_care_clinic'), spa: g('day_spa'), massage: g('massage_therapist'),
  plumber: g('plumber'), electrician: g('electrician'), locksmith: g('locksmith'), moving_company: g('moving_company'), storage: g('self_storage_facility'),
  lawyer: g('lawyer'), accounting: g('accountant'),
  gym: g('gym'), fitness_center: g('fitness_center'), yoga_studio: g('yoga_studio'),
  physiotherapist: g('physical_therapist'), chiropractor: g('chiropractor'), doctor: g('doctor'), medical_clinic: g('medical_clinic'),
  restaurant: g('restaurant'), bakery: g('bakery'), cafe: g('cafe'), coffee_shop: g('coffee_shop'), catering_service: g('caterer'),
  meal_delivery: g('meal_delivery'), meal_takeaway: g('takeout_restaurant'), pizza_restaurant: g('pizza_restaurant'), sushi_restaurant: g('sushi_restaurant'),
  vegan_restaurant: g('vegan_restaurant'), vegetarian_restaurant: g('vegetarian_restaurant'), middle_eastern_restaurant: g('middle_eastern_restaurant'),
  hamburger_restaurant: g('hamburger_restaurant'), breakfast_restaurant: g('breakfast_restaurant'), barbecue_restaurant: g('barbecue_restaurant'),
  photographer: g('photographer'),
  car_repair: g('auto_repair_shop'), car_wash: g('car_wash'),
};

export const verticalFor = (primary: string): Vertical | null => VERTICALS.find((v) => v.primaries.includes(primary)) ?? null;

/** Every category the map lists for a family: what "related" means for a competitor's category. */
function familyCategories(f: Family): Set<string> {
  const out = new Set<string>();
  for (const v of VERTICALS) if (v.family === f) { for (const p of v.primaries) out.add(p); for (const r of v.related) out.add(r.gcid); }
  return out;
}

// ── competitors ───────────────────────────────────────────────────────────────────────────────────

/** What we keep about the competitors (only our own derived counts: no Places content is stored). */
export interface CompetitorTally { total: number; counts: Record<string, number> }
export interface CompetitorPlace { id?: string; primaryType?: string; types?: string[] }

/** Top results -> how many of them carry each category (each place counted once per category). */
export function tallyCompetitors(places: CompetitorPlace[], selfPlaceId: string | null, pool = COMPETITOR_POOL): CompetitorTally {
  const top = places.filter((p) => p && (!selfPlaceId || p.id !== selfPlaceId)).slice(0, pool);
  const counts: Record<string, number> = {};
  for (const p of top) {
    const cats = new Set<string>();
    for (const t of [p.primaryType, ...(Array.isArray(p.types) ? p.types : [])]) {
      const c = typeof t === 'string' ? PLACES_TYPE_GCID[t] : undefined;
      if (c) cats.add(c);
    }
    for (const c of cats) counts[c] = (counts[c] ?? 0) + 1;
  }
  return { total: top.length, counts };
}

// ── suggestions ───────────────────────────────────────────────────────────────────────────────────

export interface Suggestion { name: string; displayName: string; reason: string; source: 'competitors' | 'services' | 'common' }

export interface SuggestInput {
  primary: string;
  existing: string[];
  tally: CompetitorTally | null;
  /** the business's own words: service names and descriptions, and the profile description */
  texts: string[];
  /** Hebrew names from categories:batchGet. A category without a name here is not valid: never suggested. */
  names: Record<string, string>;
  /** categories the owner removed after we added them: not suggested again */
  removed?: string[];
}

const norm = (s: string) => ` ${s.toLowerCase().replace(/["'׳״`]/g, '').replace(/[^\p{L}\p{N}/]+/gu, ' ').trim()} `;

// Hebrew glues one-letter words to the next one ("בשתלים", "ולדוד"): a keyword may follow one of them.
const PREFIXES = ['', 'ב', 'ל', 'ו', 'ה', 'מ', 'ש', 'כ', 'וב', 'ול', 'וה', 'שב', 'של'];

/** The first of the business's own phrases that mentions one of the keywords (whole words), or null. */
export function matchService(keywords: string[], texts: string[]): string | null {
  for (const t of texts) {
    const hay = norm(t);
    if (!hay.trim()) continue;
    if (keywords.some((k) => { const n = norm(k).trim(); return !!n && PREFIXES.some((p) => hay.includes(` ${p}${n} `)); })) return t;
  }
  return null;
}

const short = (s: string) => { const one = s.replace(/\s+/g, ' ').trim(); return one.length > 40 ? `${one.slice(0, 38).trim()}…` : one; };

export const REASON = {
  competitors: (n: number, total: number) => `${n} מתוך ${total} המתחרים המובילים באזור רשומים גם בקטגוריה הזו`,
  services: (service: string) => `מתאים לשירות "${short(service)}" שמופיע אצלכם`,
  common: 'קטגוריה נפוצה אצל עסקים בתחום שלכם',
};

/**
 * Up to 5 relevant categories, never the primary, never one the listing already has, never past the
 * limit of 9. Relevant means one of:
 *   • in the map of the vertical, with evidence: competitors use it (>= 2), or a service of the business
 *     matches it, or it is marked `common` for the vertical;
 *   • not in the vertical's map, but >= 2 of the top competitors use it AND it belongs to the same family.
 * Anything else (an unknown primary, a random competitor type) gives nothing.
 */
export function buildSuggestions(inp: SuggestInput): Suggestion[] {
  const room = Math.max(0, MAX_ADDITIONAL - inp.existing.length);
  const v = verticalFor(inp.primary);
  if (!room || !v) return [];
  const skip = new Set([inp.primary, ...inp.existing, ...(inp.removed ?? [])]);
  const fam = familyCategories(v.family);
  const total = inp.tally?.total ?? 0;
  const comp = (c: string) => (total >= MIN_COMPETITORS ? inp.tally?.counts[c] ?? 0 : 0);
  const scored: (Suggestion & { score: number })[] = [];
  const consider = (c: string, entry: MapEntry | null) => {
    if (skip.has(c) || !isCategoryName(c) || scored.some((s) => s.name === c)) return;
    const displayName = inp.names[c];
    if (!displayName) return;                        // not a category Google knows: never shown
    const n = comp(c);
    const service = entry ? matchService(entry.keywords, inp.texts) : null;
    let s: Suggestion | null = null;
    if (n >= MIN_COMPETITORS && (entry || fam.has(c))) s = { name: c, displayName, reason: REASON.competitors(n, total), source: 'competitors' };
    else if (entry && service) s = { name: c, displayName, reason: REASON.services(service), source: 'services' };
    else if (entry?.common) s = { name: c, displayName, reason: REASON.common, source: 'common' };
    if (s) scored.push({ ...s, score: n * 2 + (service ? 1.5 : 0) + (entry?.common ? 0.5 : 0) + (entry ? 0.25 : 0) });
  };
  for (const r of v.related) consider(r.gcid, r);
  for (const c of Object.keys(inp.tally?.counts ?? {})) consider(c, null);
  return scored.sort((a, b) => b.score - a.score).slice(0, Math.min(MAX_SUGGESTIONS, room)).map(({ score: _s, ...rest }) => rest);
}

/** Every id the screen may need a Hebrew name for: the map of the vertical and what competitors use. */
export function candidateNames(primary: string, existing: string[], tally: CompetitorTally | null): string[] {
  const v = verticalFor(primary);
  const out = new Set<string>([primary, ...existing].filter(isCategoryName));
  if (v) for (const r of v.related) out.add(r.gcid);
  for (const c of Object.keys(tally?.counts ?? {})) out.add(c);
  return [...out].filter(isCategoryName);
}

// ── what goes to Google ───────────────────────────────────────────────────────────────────────────

export class CategoryInputError extends Error {
  constructor(public readonly code: 'invalid' | 'cap' | 'not_suggested' | 'not_confirmed' | 'primary' | 'not_ours' | 'nothing') { super(code); }
}

/** The listing's categories as Google returns them in `locations.get` (readMask includes categories). */
export function readCategories(raw: Record<string, any> | null | undefined): { primary: string; primaryName: string; additional: { name: string; displayName: string }[] } {
  const c = raw?.categories ?? {};
  const primary = isCategoryName(c?.primaryCategory?.name) ? c.primaryCategory.name : '';
  const seen = new Set<string>();
  const additional = (Array.isArray(c?.additionalCategories) ? c.additionalCategories : [])
    .filter((x: any) => isCategoryName(x?.name) && x.name !== primary && !seen.has(x.name) && seen.add(x.name))
    .map((x: any) => ({ name: x.name as string, displayName: typeof x.displayName === 'string' ? x.displayName : '' }));
  return { primary, primaryName: typeof c?.primaryCategory?.displayName === 'string' ? c.primaryCategory.displayName : '', additional };
}

/**
 * The additional categories after the owner's change: what the listing has NOW (read fresh from
 * Google), plus the approved ones, minus the removed ones. The primary is never in the list; the
 * order of the existing ones is kept; more than 9 is refused (nothing is dropped silently).
 */
export function mergeAdditional(existing: string[], primary: string, add: string[], remove: string[] = []): string[] {
  if (!isCategoryName(primary)) throw new CategoryInputError('primary');
  if ([...add, ...remove].some((n) => !isCategoryName(n))) throw new CategoryInputError('invalid');
  if ([...add, ...remove].includes(primary)) throw new CategoryInputError('primary');
  const gone = new Set(remove);
  const out: string[] = [];
  for (const n of [...existing, ...add]) if (n !== primary && !gone.has(n) && !out.includes(n)) out.push(n);
  if (out.length > MAX_ADDITIONAL) throw new CategoryInputError('cap');
  return out;
}

/** The only body and mask we ever send for categories: `categories.additionalCategories`, never the primary. */
export const CATEGORIES_MASK = 'categories.additionalCategories';
export function additionalPatch(names: string[]): { body: { categories: { additionalCategories: { name: string }[] } }; mask: string } {
  if (names.length > MAX_ADDITIONAL || names.some((n) => !isCategoryName(n))) throw new CategoryInputError('invalid');
  return { body: { categories: { additionalCategories: names.map((name) => ({ name })) } }, mask: CATEGORIES_MASK };
}

/**
 * The owner's approval from the request body: [{ name, doesIt: true }]. Every item must carry the
 * explicit "אנחנו באמת עושים את זה" and must be one of the suggestions shown right now.
 */
export function approvedFrom(body: unknown, suggested: string[]): string[] {
  const list = (body as { add?: unknown } | null)?.add;
  if (!Array.isArray(list) || !list.length || list.length > MAX_SUGGESTIONS) throw new CategoryInputError('nothing');
  const out: string[] = [];
  for (const it of list) {
    const name = (it as { name?: unknown } | null)?.name;
    if (!isCategoryName(name)) throw new CategoryInputError('invalid');
    if ((it as { doesIt?: unknown }).doesIt !== true) throw new CategoryInputError('not_confirmed');
    if (!suggested.includes(name)) throw new CategoryInputError('not_suggested');
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

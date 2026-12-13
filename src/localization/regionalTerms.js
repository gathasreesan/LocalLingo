// Editable draft terminology, indexed by the canonical English term or category ID.
const categories = {
  plantCategory: {
    residential: ['ഗാർഹിക', 'आवासीय'],
    commercial: ['വാണിജ്യ', 'व्यावसायिक'],
    industrial: ['വ്യാവസായിക', 'औद्योगिक'],
  },
  mountingType: {
    rooftop: ['മേൽക്കൂരയിൽ സ്ഥാപിച്ചത്', 'छत पर स्थापित'],
    ground_mounted: ['നിലത്ത് സ്ഥാപിച്ചത്', 'भूमि पर स्थापित'],
  },
  serviceFrequency: {
    monthly: ['മാസത്തിലൊരിക്കൽ', 'हर महीने'],
    quarterly: ['മൂന്ന് മാസത്തിലൊരിക്കൽ', 'हर तीन महीने में'],
    half_yearly: ['ആറ് മാസത്തിലൊരിക്കൽ', 'हर छह महीने में'],
    annual: ['വർഷത്തിലൊരിക്കൽ', 'साल में एक बार'],
  },
  serviceId: {
    panel_cleaning: ['സോളാർ പാനൽ ശുചീകരണം', 'सौर पैनलों की सफ़ाई'],
    inverter_inspection: ['ഇൻവെർട്ടർ പരിശോധന', 'इन्वर्टर का निरीक्षण'],
    electrical_test: ['വൈദ്യുത സുരക്ഷാ പരിശോധന', 'विद्युत सुरक्षा परीक्षण'],
    battery_inspection: ['ബാറ്ററി പരിശോധന', 'बैटरी का निरीक्षण'],
    performance_review: ['പ്രവർത്തനക്ഷമതാ വിലയിരുത്തൽ', 'प्रदर्शन की समीक्षा'],
    monitoring: ['വിദൂര നിരീക്ഷണം', 'दूरस्थ निगरानी'],
  },
};

const terminology = {
  inverter: ['ഇൻവെർട്ടർ', 'इन्वर्टर'],
  'solar string': ['സോളാർ പാനലുകളുടെ ശ്രേണി', 'सौर पैनलों की स्ट्रिंग'],
  'grid import': ['ഗ്രിഡിൽ നിന്ന് സ്വീകരിക്കുന്ന വൈദ്യുതി', 'ग्रिड से ली गई बिजली'],
  'grid export': ['ഗ്രിഡിലേക്ക് നൽകുന്ന വൈദ്യുതി', 'ग्रिड को दी गई बिजली'],
  soiling: ['പാനലുകളിൽ പൊടിയും അഴുക്കും അടിയുന്നത്', 'पैनलों पर धूल और गंदगी का जमाव'],
  curtailment: ['വൈദ്യുതോൽപാദന നിയന്ത്രണം', 'विद्युत उत्पादन में नियोजित कटौती'],
  irradiance: ['സൗരവികിരണ തീവ്രത', 'सौर विकिरण की तीव्रता'],
  'insulation fault': ['ഇൻസുലേഷൻ തകരാർ', 'इन्सुलेशन दोष'],
  earthing: ['എർത്തിങ്', 'अर्थिंग'],
  'performance ratio': ['പ്രകടന അനുപാതം', 'प्रदर्शन अनुपात'],
  'temperature derating': ['താപനില ഉയരുമ്പോഴുള്ള ശേഷിക്കുറവ്', 'तापमान बढ़ने से क्षमता में कमी'],
  commissioning: ['പരിശോധിച്ച് പ്രവർത്തനക്ഷമമാക്കൽ', 'परीक्षण के बाद संचालन शुरू करना'],
  'preventive maintenance': ['തകരാറുകൾ തടയാനുള്ള പരിപാലനം', 'निवारक रखरखाव'],
  'reactive maintenance': ['തകരാറിനു ശേഷമുള്ള അറ്റകുറ്റപ്പണി', 'खराबी के बाद की मरम्मत'],
  'battery capacity': ['ബാറ്ററിയുടെ സംഭരണശേഷി', 'बैटरी की भंडारण क्षमता'],
  'power factor': ['പവർ ഫാക്ടർ', 'शक्ति गुणांक'],
  overvoltage: ['അമിത വോൾട്ടേജ്', 'अतिवोल्टता'],
  'circuit breaker': ['സർക്യൂട്ട് ബ്രേക്കർ', 'सर्किट ब्रेकर'],
  'generation loss': ['വൈദ്യുതോൽപാദനത്തിലെ നഷ്ടം', 'विद्युत उत्पादन में हानि'],
  validity: ['കാലാവധി', 'वैधता अवधि'],
  'unit price': ['യൂണിറ്റ് നിരക്ക്', 'प्रति इकाई दर'],
  discount: ['കിഴിവ്', 'छूट'],
  tax: ['നികുതി', 'कर'],
};

export function fillRegionalDrafts(store) {
  for (const [i, locale] of ['ml', 'hi'].entries()) {
    for (const [group, entries] of Object.entries(categories)) {
      for (const [id, labels] of Object.entries(entries)) {
        if (store.resolveCategory(group, id, locale).missing) {
          store.setCategoryTranslation(locale, group, id, labels[i]);
        }
      }
    }
    for (const entry of store.getGlossaryTerms()) {
      if (entry.preferredTranslations?.[locale]?.trim()) continue;
      const value = entry.preserveExact ? entry.term : terminology[entry.term.toLowerCase()]?.[i];
      if (value) store.upsertGlossaryTerm({ term: entry.term, preferredTranslations: { [locale]: value } });
    }
  }
}

// These labels have proposal-specific meanings. Do not force them in general translation.
export const proposalLabels = {
  'prepared for': ['സ്വീകർത്താവ്', 'प्राप्तकर्ता'],
  'proposal reference': ['സേവന നിർദേശത്തിന്റെ റഫറൻസ് നമ്പർ', 'प्रस्ताव संदर्भ संख्या'],
  'annual solar maintenance proposal': ['സൗരോർജ നിലയത്തിന്റെ വാർഷിക പരിപാലന നിർദേശം', 'सौर संयंत्र के वार्षिक रखरखाव का प्रस्ताव'],
  'integrated solar asset care proposal': ['സൗരോർജ ആസ്തികളുടെ സമഗ്ര പരിപാലന നിർദേശം', 'सौर परिसंपत्तियों के समग्र रखरखाव का प्रस्ताव'],
  'solar performance improvement proposal': ['സൗരോർജ നിലയത്തിന്റെ പ്രവർത്തനക്ഷമത മെച്ചപ്പെടുത്താനുള്ള നിർദേശം', 'सौर संयंत्र का प्रदर्शन सुधारने का प्रस्ताव'],
  'electrical safety and maintenance proposal': ['വൈദ്യുത സുരക്ഷയും പരിപാലനവും സംബന്ധിച്ച നിർദേശം', 'विद्युत सुरक्षा और रखरखाव का प्रस्ताव'],
  'solar service renewal proposal': ['സൗരോർജ സേവനങ്ങൾ പുതുക്കാനുള്ള നിർദേശം', 'सौर सेवाओं के नवीनीकरण का प्रस्ताव'],
  'service frequency': ['സേവന ഇടവേള', 'सेवा की आवृत्ति'],
  'installation type': ['സ്ഥാപന രീതി', 'स्थापना का प्रकार'],
  'mounting type': ['സ്ഥാപന രീതി', 'स्थापना का प्रकार'],
  'plant category': ['നിലയത്തിന്റെ വിഭാഗം', 'संयंत्र की श्रेणी'],
  'proposed services': ['നിർദേശിക്കുന്ന സേവനങ്ങൾ', 'प्रस्तावित सेवाएँ'],
  service: ['സേവനം', 'सेवा'],
  quantity: ['എണ്ണം', 'संख्या'],
  'unit price': terminology['unit price'],
  'line total': ['സേവനത്തിന്റെ ആകെ തുക', 'मद की कुल राशि'],
  subtotal: ['കിഴിവിനും നികുതിക്കും മുമ്പുള്ള തുക', 'उप-योग'],
  discount: terminology.discount,
  tax: terminology.tax,
  'total proposal value': ['ആകെ നൽകേണ്ട തുക', 'कुल देय राशि'],
};

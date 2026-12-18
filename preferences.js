(() => {
  const LANGUAGE_KEY = "medicineDostLanguage";
  const THEME_KEY = "medicineDostTheme";

  const translations = {
    en: {
      home: "Home",
      services: "Services",
      about: "About",
      contact: "Contact",
      orderMedicines: "Order Medicines",
      submit: "Submit Request",
      customerName: "Your Name",
      mobile: "Mobile Number",
      address: "Delivery Address",
      medicineList: "Medicine Names",
      message: "Additional Instructions",
      requiredFields: "Please fill in all required fields.",
      invalidMobile: "Please enter a valid 10-digit mobile number.",
      maxDocuments: "You can upload a maximum of 5 documents.",
      invalidFile: "Only JPG, PNG, WEBP and PDF files are allowed.",
      fileSize: "Each document must be smaller than 5 MB.",
      submitting: "Submitting your medicine request...",
      connectionError: "Unable to connect. Please try again later.",
      requestError: "Your request could not be submitted.",
      success: "Thank you! Your medicine request has been received.",

      dashboard: "Dashboard",
      orders: "Orders",
      logout: "Logout",
      search: "Search orders...",
      all: "All",
      new: "New",
      pending: "Pending",
      completed: "Completed",
      light: "Light",
      dark: "Dark",
      system: "System",
      language: "Language",
      theme: "Theme",
    },

    hi: {
      home: "होम",
      services: "हमारी सेवाएँ",
      about: "हमारे बारे में",
      contact: "संपर्क करें",
      orderMedicines: "दवाइयाँ ऑर्डर करें",
      submit: "रिक्वेस्ट भेजें",
      customerName: "आपका नाम",
      mobile: "मोबाइल नंबर",
      address: "डिलीवरी का पता",
      medicineList: "दवाइयों के नाम",
      message: "अतिरिक्त जानकारी",
      requiredFields: "कृपया सभी जरूरी जानकारी भरें।",
      invalidMobile: "कृपया 10 अंकों का सही मोबाइल नंबर डालें।",
      maxDocuments: "आप अधिकतम 5 दस्तावेज अपलोड कर सकते हैं।",
      invalidFile: "केवल JPG, PNG, WEBP और PDF फाइलें स्वीकार हैं।",
      fileSize: "हर दस्तावेज 5 MB से छोटा होना चाहिए।",
      submitting: "आपकी दवाई की रिक्वेस्ट भेजी जा रही है...",
      connectionError: "कनेक्शन नहीं हो पाया। कृपया दोबारा कोशिश करें।",
      requestError: "आपकी रिक्वेस्ट भेजी नहीं जा सकी।",
      success: "धन्यवाद! आपकी दवाई की रिक्वेस्ट प्राप्त हो गई है।",

      dashboard: "डैशबोर्ड",
      orders: "ऑर्डर्स",
      logout: "लॉगआउट",
      search: "ऑर्डर खोजें...",
      all: "सभी",
      new: "नया",
      pending: "पेंडिंग",
      completed: "पूरा हुआ",
      light: "लाइट",
      dark: "डार्क",
      system: "सिस्टम",
      language: "भाषा",
      theme: "थीम",
    },
  };

  let language = localStorage.getItem(LANGUAGE_KEY) || "en";
  let theme = localStorage.getItem(THEME_KEY) || "system";

  if (!translations[language]) language = "en";
  if (!["light", "dark", "system"].includes(theme)) theme = "system";

  function t(key) {
    return translations[language][key] || translations.en[key] || key;
  }

  function applyLanguage() {
    document.documentElement.lang = language;

    const languageSelect = document.getElementById("languageSelect");
    if (languageSelect) languageSelect.value = language;

    document.querySelectorAll("[data-i18n]").forEach((element) => {
      element.textContent = t(element.dataset.i18n);
    });

    document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
      element.placeholder = t(element.dataset.i18nPlaceholder);
    });

    document.querySelectorAll("[data-i18n-aria-label]").forEach((element) => {
      element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel));
    });

    document.dispatchEvent(
      new CustomEvent("languageChanged", {
        detail: { language },
      }),
    );
  }

  function applyTheme() {
    const systemDark =
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;

    const activeTheme =
      theme === "system" ? (systemDark ? "dark" : "light") : theme;

    document.documentElement.dataset.theme = activeTheme;
    const themeSelect = document.getElementById("themeSelect");
    if (themeSelect) themeSelect.value = theme;
    document.documentElement.dataset.themePreference = theme;

    document.dispatchEvent(
      new CustomEvent("themeChanged", {
        detail: { theme, activeTheme },
      }),
    );
  }

  function setLanguage(value) {
    if (!translations[value]) return;

    language = value;
    localStorage.setItem(LANGUAGE_KEY, language);
    applyLanguage();
  }

  function setTheme(value) {
    if (!["light", "dark", "system"].includes(value)) return;

    theme = value;
    localStorage.setItem(THEME_KEY, theme);
    applyTheme();
  }

  window.MedicineDostPreferences = {
    t,
    setLanguage,
    setTheme,
    getLanguage: () => language,
    getTheme: () => theme,
    applyLanguage,
    applyTheme,
  };


document.addEventListener("DOMContentLoaded", () => {
    const languageSelect = document.getElementById("languageSelect");
    const themeSelect = document.getElementById("themeSelect");

    languageSelect?.addEventListener("change", () => {
        setLanguage(languageSelect.value);
    });

    themeSelect?.addEventListener("change", () => {
        setTheme(themeSelect.value);
    });
});


  if (window.matchMedia) {
    window
      .matchMedia("(prefers-color-scheme: dark)")
      .addEventListener("change", () => {
        if (theme === "system") applyTheme();
      });
  }

  applyTheme();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", applyLanguage);
  } else {
    applyLanguage();
  }
})();

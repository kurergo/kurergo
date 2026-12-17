(() => {
  "use strict";
  const body = document.body;
  const counterId = Number(body.dataset.metrikaId);
  // Keep only a click flag and a verified campaign name in this tab.
  const session = {
    get(key) { try { return sessionStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { sessionStorage.setItem(key, value); return true; } catch { return false; } }
  };
  // Only use complete partner URLs from the build. Never forward arbitrary query values.
  const campaigns = JSON.parse(body.dataset.partnerCampaigns || "{}");
  const query = new URLSearchParams(location.search);
  const group = query.get("kg_group") || (query.get("utm_content") || "").split("_")[1];
  const matched = Object.keys(campaigns).find(key => campaigns[key].group === group);
  const internal = document.referrer?.startsWith(location.origin + "/");
  const inbound = ["utm_source","utm_campaign","yclid","kg_group","utm_content"].some(key => query.has(key));
  const campaign = body.dataset.fixedCampaign || matched ||
    (internal && !inbound ? session.get("kg:campaign") : "");
  const approved = Object.hasOwn(campaigns, campaign) ? campaign : "";
  session.set("kg:campaign", approved);
  if (approved) {
    document.querySelectorAll("a[data-registration-cta]").forEach(link => {
      link.href = campaigns[approved].url;
    });
  }
  let uniqueClicked = session.get("kg:registration-click") === "1";
  let analyticsLoaded = false;
  const pageContext = () => ({
    landing_url: location.origin + location.pathname,
    region: body.dataset.pageRegion || "unspecified",
    partner_campaign: approved || "default",
    variant: body.dataset.landingVariant || "conversion-v1",
    transport: (document.querySelector("[data-eligibility-check]")?.open && document.querySelector('[data-eligibility-form] [name="transport"]')?.value) || body.dataset.pageTransport || "unspecified"
  });
  const goal = (name, params = {}) => {
    if (typeof window.ym === "function") {
      window.ym(counterId, "reachGoal", name, { ...pageContext(), ...params });
    }
  };
  const loadAnalytics = () => {
    if (analyticsLoaded || !counterId) return;
    analyticsLoaded = true;
    window.ym = window.ym || function () { (window.ym.a = window.ym.a || []).push(arguments); };
    window.ym.l = Date.now();
    const tag = document.createElement("script");
    tag.async = true;
    tag.src = `https://mc.yandex.ru/metrika/tag.js?id=${counterId}`;
    document.head.append(tag);
    // Start on page load. Session replay remains disabled.
    window.ym(counterId, "init", { clickmap: true, trackLinks: true, accurateTrackBounce: true, webvisor: false, params: pageContext() });
  };
  loadAnalytics();

  // One registration event per physical activation; /go/ emits only its separate diagnostic goal.
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    if (link.hasAttribute("data-registration-cta")) {
      const params = { placement: link.dataset.cta || "registration", time: new Date().toISOString() };
      goal(body.dataset.registrationClickGoal || "registration_cta_click", params);
      if (!uniqueClicked) {
        uniqueClicked = true;
        session.set("kg:registration-click", "1");
        goal("registration_click_unique", params);
      }
    } else if (link.hasAttribute("data-help-link")) goal("help_opened", { destination: link.pathname });
    else if (link.dataset.cta === "city") goal("city_click", { city: link.dataset.city });
  });

  const check = document.querySelector("[data-eligibility-check]");
  check?.addEventListener("toggle", () => { if (check.open) goal("eligibility_check_opened"); });
  const eligibility = document.querySelector("[data-eligibility-form]");
  const eligibilitySubmit = eligibility?.querySelector('button[type="submit"]');
  if (eligibilitySubmit) eligibilitySubmit.disabled = false;
  eligibility?.addEventListener("submit", (event) => {
    event.preventDefault();
    const age = eligibility.elements.age.value;
    const transport = eligibility.elements.transport.value;
    const result = eligibility.querySelector("[data-eligibility-result]");
    const exploring = eligibility.elements.readiness.value === "explore";
    const ageNote = age === "under18" ? "Сначала уточните минимальный возраст и требования к согласию представителя для вашего города и формата. " : "Уточните возрастные требования и список документов для своего способа оформления. ";
    const transportNote = transport === "car" ? "Проверьте требования к водителю и автомобилю, посчитайте расходы на пробег. " : transport === "bike" ? "Уточните требования к велосипеду и экипировке до оплаты аренды. " : "Оцените расстояния и нагрузку при пешей доставке. ";
    const next = exploring ? "Сравните расходы и порядок оформления. Анкету можно открыть позже." : "В официальной анкете выберите город и формат. Затем завершите подключение по инструкции сервиса и выберите доступное время для первых доставок.";
    result.textContent = "Для города «" + eligibility.elements.city.value.trim() + "» у нас нет подтверждённых актуальных данных о наборе. Доступность уточняется в официальной анкете. " + ageNote + transportNote + next;
    result.hidden = false;
    eligibility.querySelector("[data-next-register]").hidden = exploring;
    eligibility.querySelector("[data-next-explore]").hidden = !exploring;
    goal("eligibility_check_completed", { result: "official_check_required", transport });
  });

  eligibility?.addEventListener("input", () => {
    for (const part of ["eligibility-result", "next-register", "next-explore"]) {
      eligibility.querySelector("[data-" + part + "]").hidden = true;
    }
  });
  const calc = document.querySelector("[data-income-calculator]");
  if (calc) {
    const format = new Intl.NumberFormat("ru-RU");
    const update = () => {
      const hours = Number(calc.elements.hours.value);
      const days = Number(calc.elements.days.value);
      const rate = Number(calc.elements.rate.value);
      const valid = rate > 0 && calc.checkValidity();
      const total = Math.round(hours * days * rate * 4.4);
      const expenses = Math.max(0, Number(calc.elements.expenses?.value) || 0);
      const tax = Math.min(100, Math.max(0, Number(calc.elements.tax?.value) || 0));
      calc.querySelector('[data-calc-output="hours"]').textContent = hours;
      calc.querySelector('[data-calc-output="days"]').textContent = days;
      calc.querySelector("[data-calc-result]").textContent = valid ? format.format(total) : "—";
      const net = calc.querySelector("[data-calc-net]");
      if (net) net.textContent = valid ? format.format(Math.round(total * (1 - tax / 100) - expenses)) : "—";
    };
    calc.addEventListener("input", update);
    calc.addEventListener("change", () => goal("calculator_change"));
    calc.addEventListener("submit", (event) => event.preventDefault());
    update();
  }
  const header = document.querySelector("[data-header]");
  if (header) {
    const updateHeader = () => header.classList.toggle("is-scrolled", scrollY > 8);
    window.addEventListener("scroll", updateHeader, { passive: true });
    updateHeader();
  }
})();

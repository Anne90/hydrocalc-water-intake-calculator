(function () {
  "use strict";

  const LBS_PER_KG = 2.20462262185;
  const ML_PER_OZ = 29.5735295625;

  const LIMITS = {
    us: { min: 55, max: 550, sliderMax: 350, defaultWeight: 155, label: "lbs" },
    metric: { min: 25, max: 250, sliderMax: 160, defaultWeight: 70, label: "kg" }
  };

  const EXERCISE_MAX = 300;
  const BOOSTS_OZ = {
    climate: 16,
    creatine: 16,
    pregnant: 10,
    breastfeeding: 24
  };

  const SCHEDULE_CUES = [
    "Wake-up hydration",
    "Mid-morning sip",
    "Pre-lunch glass",
    "Early afternoon boost",
    "Mid-afternoon refresh",
    "Pre-dinner glass",
    "Evening wind-down",
    "Final light glass"
  ];

  // Pure calculation engine (also testable in Node)
  function calculateHydration(params) {
    const unit = params.unit === "metric" ? "metric" : "us";
    const lim = LIMITS[unit];

    const rawWeight = Number(params.weight);
    const weightValid =
      params.weight !== "" &&
      params.weight !== null &&
      params.weight !== undefined &&
      Number.isFinite(rawWeight) &&
      rawWeight >= lim.min &&
      rawWeight <= lim.max;
    const clampedWeight = Number.isFinite(rawWeight)
      ? Math.min(lim.max, Math.max(lim.min, rawWeight))
      : lim.defaultWeight;

    const rawExercise = Number(params.exerciseMinutes);
    const exerciseValid =
      params.exerciseMinutes !== "" &&
      params.exerciseMinutes !== null &&
      params.exerciseMinutes !== undefined &&
      Number.isFinite(rawExercise) &&
      rawExercise >= 0 &&
      rawExercise <= EXERCISE_MAX;
    const clampedExercise = Number.isFinite(rawExercise)
      ? Math.min(EXERCISE_MAX, Math.max(0, rawExercise))
      : 0;

    const isValid = weightValid && exerciseValid;

    const weightLbs = unit === "metric" ? clampedWeight * LBS_PER_KG : clampedWeight;
    const baseOz = weightLbs * 0.5;
    const exerciseOz = (clampedExercise / 30) * 12;

    const climateOz = params.climate ? BOOSTS_OZ.climate : 0;
    const creatineOz = params.creatine ? BOOSTS_OZ.creatine : 0;
    const pregnantOz = params.pregnant ? BOOSTS_OZ.pregnant : 0;
    const breastfeedingOz = params.breastfeeding ? BOOSTS_OZ.breastfeeding : 0;

    const totalOz = baseOz + exerciseOz + climateOz + creatineOz + pregnantOz + breastfeedingOz;
    const totalMl = totalOz * ML_PER_OZ;
    const totalLiters = totalMl / 1000;

    return {
      unit,
      isValid,
      weightValid,
      exerciseValid,
      clampedWeight,
      clampedExercise,
      baseOz,
      exerciseOz,
      climateOz,
      creatineOz,
      pregnantOz,
      breastfeedingOz,
      totalOz,
      totalMl,
      totalLiters,
      cups8oz: totalOz / 8,
      bottles32oz: totalOz / 32,
      bottles500ml: totalMl / 500
    };
  }

  function parseTimeToMinutes(timeStr, fallbackMinutes) {
    if (typeof timeStr !== "string" || !/^\d{1,2}:\d{2}$/.test(timeStr)) {
      return fallbackMinutes;
    }
    const [h, m] = timeStr.split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
      return fallbackMinutes;
    }
    return h * 60 + m;
  }

  function formatMinutes12h(totalMins) {
    const normalized = ((Math.round(totalMins) % 1440) + 1440) % 1440;
    const hours24 = Math.floor(normalized / 60);
    const mins = normalized % 60;
    const period = hours24 >= 12 ? "PM" : "AM";
    const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
    return `${hours12}:${String(mins).padStart(2, "0")} ${period}`;
  }

  function buildSchedule(totalOz, totalMl, wakeTimeStr, sleepTimeStr) {
    const wakeMins = parseTimeToMinutes(wakeTimeStr, 7 * 60);
    let sleepMins = parseTimeToMinutes(sleepTimeStr, 22 * 60 + 30);

    // Handle overnight schedules (e.g., wake 8:00 AM, bed 1:00 AM)
    if (sleepMins <= wakeMins) {
      sleepMins += 1440;
    }

    const awakeDuration = sleepMins - wakeMins;
    // Finish 90 mins before bed when awake window allows
    const stopBuffer = awakeDuration > 240 ? 90 : 30;
    const activeWindow = Math.max(120, awakeDuration - stopBuffer);

    let slots = 7;
    if (totalOz < 60 || activeWindow < 480) {
      slots = 6;
    } else if (totalOz >= 115 && activeWindow >= 720) {
      slots = 8;
    }

    const perSlotOz = totalOz / slots;
    const perSlotMl = totalMl / slots;
    const step = activeWindow / (slots - 1);

    const items = [];
    for (let i = 0; i < slots; i++) {
      const slotMins = wakeMins + i * step;
      items.push({
        timeLabel: formatMinutes12h(slotMins),
        cue: SCHEDULE_CUES[i] || `Hydration serving ${i + 1}`,
        oz: perSlotOz,
        ml: perSlotMl
      });
    }

    return { slots, perSlotOz, perSlotMl, items };
  }

  // Export for Node unit testing if loaded via require()
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      calculateHydration,
      buildSchedule,
      formatMinutes12h,
      LBS_PER_KG,
      ML_PER_OZ
    };
    return;
  }

  // Browser DOM wiring
  let currentUnit = "us";
  let lastPlanText = "";

  const unitButtons = document.querySelectorAll(".unit-btn");
  const weightInput = document.getElementById("weight-input");
  const weightSlider = document.getElementById("weight-slider");
  const weightUnitLabel = document.getElementById("weight-unit-label");
  const weightRangeHint = document.getElementById("weight-range-hint");
  const weightError = document.getElementById("weight-error");

  const exerciseInput = document.getElementById("exercise-input");
  const exerciseButtons = document.querySelectorAll(".pill-btn");
  const exerciseError = document.getElementById("exercise-error");
  const exerciseBonusHint = document.getElementById("exercise-bonus-hint");
  const boostMetaEls = document.querySelectorAll("[data-boost-key]");
  const resultCard = document.querySelector(".result-card");

  const optClimate = document.getElementById("opt-climate");
  const optCreatine = document.getElementById("opt-creatine");
  const optPregnant = document.getElementById("opt-pregnant");
  const optBreastfeeding = document.getElementById("opt-breastfeeding");

  const wakeTimeInput = document.getElementById("wake-time");
  const sleepTimeInput = document.getElementById("sleep-time");

  const resultPrimary = document.getElementById("result-primary");
  const resultSecondary = document.getElementById("result-secondary");
  const equivCups = document.getElementById("equiv-cups");
  const equivBottles32 = document.getElementById("equiv-bottles-32");
  const equivBottles500 = document.getElementById("equiv-bottles-500");
  const breakdownList = document.getElementById("breakdown-list");
  const scheduleSummary = document.getElementById("schedule-summary");
  const scheduleList = document.getElementById("schedule-list");
  const copyPlanBtn = document.getElementById("copy-plan-btn");

  function fmtOz(oz) {
    return `${Math.round(oz)} oz`;
  }

  function fmtMl(ml) {
    const rounded = Math.round(ml / 10) * 10;
    return `${rounded.toLocaleString("en-US")} ml`;
  }

  function fmtLiters(liters) {
    return `${liters.toFixed(2)} L`;
  }

  function fmtPrimaryAmount(oz, ml) {
    return currentUnit === "us" ? fmtOz(oz) : `${Math.round(ml / 10) * 10} ml`;
  }

  function syncExercisePills(val) {
    exerciseButtons.forEach((btn) => {
      const preset = Number(btn.dataset.exercise);
      btn.classList.toggle("active", preset === val);
    });
  }

  function updateUnitHints() {
    if (currentUnit === "us") {
      exerciseBonusHint.textContent = "+12 oz / 30 min";
    } else {
      exerciseBonusHint.textContent = "+355 ml / 30 min";
    }

    boostMetaEls.forEach((el) => {
      const key = el.dataset.boostKey;
      const oz = BOOSTS_OZ[key];
      const mlRounded = Math.round((oz * ML_PER_OZ) / 10) * 10;
      el.textContent = currentUnit === "us"
        ? `+${oz} oz (+${mlRounded} ml)`
        : `+${mlRounded} ml (+${oz} oz)`;
    });
  }

  function render() {
    const lim = LIMITS[currentUnit];
    const weightVal = weightInput.value.trim();
    const exVal = exerciseInput.value.trim();

    const parsedWeight = weightVal === "" ? "" : Number(weightVal);
    const parsedExercise = exVal === "" ? "" : Number(exVal);

    const calc = calculateHydration({
      unit: currentUnit,
      weight: parsedWeight,
      exerciseMinutes: parsedExercise,
      climate: optClimate.checked,
      creatine: optCreatine.checked,
      pregnant: optPregnant.checked,
      breastfeeding: optBreastfeeding.checked
    });

    // Clear inline validation state
    weightInput.classList.toggle("is-invalid", !calc.weightValid);
    exerciseInput.classList.toggle("is-invalid", !calc.exerciseValid);

    if (!calc.weightValid) {
      weightError.textContent = `Please enter a valid weight between ${lim.min} and ${lim.max} ${lim.label}.`;
    } else {
      weightError.textContent = "";
    }

    if (!calc.exerciseValid) {
      exerciseError.textContent = `Please enter daily exercise between 0 and ${EXERCISE_MAX} minutes.`;
    } else {
      exerciseError.textContent = "";
    }

    // Pause output gracefully when inputs are invalid (never show misleading numbers)
    if (!calc.isValid) {
      resultCard.classList.add("is-paused");
      resultPrimary.textContent = "--";
      resultSecondary.textContent = !calc.weightValid
        ? `Enter a weight between ${lim.min} and ${lim.max} ${lim.label} to calculate`
        : `Enter exercise minutes between 0 and ${EXERCISE_MAX} to calculate`;
      equivCups.textContent = "--";
      equivBottles32.textContent = "--";
      equivBottles500.textContent = "--";
      breakdownList.innerHTML = `<li class="empty-state">Waiting for valid input to show your breakdown.</li>`;
      scheduleSummary.textContent = "Schedule paused until input is valid";
      scheduleList.innerHTML = `<li class="empty-state">Fix the highlighted field on the left to generate your hydration schedule.</li>`;
      copyPlanBtn.disabled = true;
      lastPlanText = "";
      return;
    }

    resultCard.classList.remove("is-paused");
    copyPlanBtn.disabled = false;

    // Keep slider synced within its visual track
    const sliderVal = Math.min(lim.sliderMax, Math.max(lim.min, Math.round(calc.clampedWeight)));
    weightSlider.value = String(sliderVal);

    // Primary & secondary display
    if (currentUnit === "us") {
      resultPrimary.textContent = fmtOz(calc.totalOz);
      resultSecondary.textContent = `${fmtLiters(calc.totalLiters)} · ${fmtMl(calc.totalMl)} per day`;
    } else {
      resultPrimary.textContent = fmtLiters(calc.totalLiters);
      resultSecondary.textContent = `${fmtMl(calc.totalMl)} · ${fmtOz(calc.totalOz)} per day`;
    }

    equivCups.textContent = calc.cups8oz.toFixed(1);
    equivBottles32.textContent = calc.bottles32oz.toFixed(1);
    equivBottles500.textContent = calc.bottles500ml.toFixed(1);

    // Breakdown list
    const rows = [
      {
        label: `Weight baseline (${Math.round(calc.clampedWeight)} ${lim.label})`,
        value: currentUnit === "us"
          ? `${fmtOz(calc.baseOz)} (${fmtLiters((calc.baseOz * ML_PER_OZ) / 1000)})`
          : `${fmtMl(calc.baseOz * ML_PER_OZ)} (${fmtOz(calc.baseOz)})`
      }
    ];

    if (calc.exerciseOz > 0) {
      rows.push({
        label: `Exercise (${Math.round(calc.clampedExercise)} min)`,
        value: `+${fmtPrimaryAmount(calc.exerciseOz, calc.exerciseOz * ML_PER_OZ)}`
      });
    }
    if (calc.climateOz > 0) {
      rows.push({
        label: "Hot / dry climate",
        value: `+${fmtPrimaryAmount(calc.climateOz, calc.climateOz * ML_PER_OZ)}`
      });
    }
    if (calc.creatineOz > 0) {
      rows.push({
        label: "Creatine / weight loss",
        value: `+${fmtPrimaryAmount(calc.creatineOz, calc.creatineOz * ML_PER_OZ)}`
      });
    }
    if (calc.pregnantOz > 0) {
      rows.push({
        label: "Pregnancy adjustment",
        value: `+${fmtPrimaryAmount(calc.pregnantOz, calc.pregnantOz * ML_PER_OZ)}`
      });
    }
    if (calc.breastfeedingOz > 0) {
      rows.push({
        label: "Breastfeeding adjustment",
        value: `+${fmtPrimaryAmount(calc.breastfeedingOz, calc.breastfeedingOz * ML_PER_OZ)}`
      });
    }

    breakdownList.innerHTML = rows
      .map((r) => `<li><span>${r.label}</span><strong>${r.value}</strong></li>`)
      .join("");

    // Schedule
    const sched = buildSchedule(calc.totalOz, calc.totalMl, wakeTimeInput.value, sleepTimeInput.value);
    const perSlotLabel = currentUnit === "us"
      ? `~${Math.round(sched.perSlotOz)} oz (${Math.round(sched.perSlotMl / 10) * 10} ml)`
      : `~${Math.round(sched.perSlotMl / 10) * 10} ml (${Math.round(sched.perSlotOz)} oz)`;

    scheduleSummary.textContent = `${sched.slots} steady servings · ${perSlotLabel} each`;

    scheduleList.innerHTML = sched.items
      .map((item) => {
        const amt = currentUnit === "us" ? `${Math.round(item.oz)} oz` : `${Math.round(item.ml / 10) * 10} ml`;
        return `<li class="schedule-item"><span class="schedule-time">${item.timeLabel}</span><span class="schedule-cue">${item.cue}</span><span class="schedule-amt">${amt}</span></li>`;
      })
      .join("");

    // Plain text for clipboard copy
    const lines = [
      `Daily Water Intake Plan (${fmtOz(calc.totalOz)} / ${fmtLiters(calc.totalLiters)} / ${calc.cups8oz.toFixed(1)} cups)`,
      ...sched.items.map((item) => {
        const amt = currentUnit === "us"
          ? `${Math.round(item.oz)} oz (${Math.round(item.ml / 10) * 10} ml)`
          : `${Math.round(item.ml / 10) * 10} ml (${Math.round(item.oz)} oz)`;
        return `- ${item.timeLabel}: ${amt} — ${item.cue}`;
      })
    ];
    lastPlanText = lines.join("\n");
  }

  function switchUnit(newUnit) {
    if (newUnit === currentUnit) return;
    const prevWeight = Number(weightInput.value);
    currentUnit = newUnit;
    const lim = LIMITS[currentUnit];

    unitButtons.forEach((btn) => {
      const active = btn.dataset.unit === currentUnit;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    let converted = lim.defaultWeight;
    if (Number.isFinite(prevWeight) && prevWeight > 0) {
      converted = newUnit === "metric"
        ? Math.round(prevWeight / LBS_PER_KG)
        : Math.round(prevWeight * LBS_PER_KG);
      converted = Math.min(lim.max, Math.max(lim.min, converted));
    }

    weightInput.min = String(lim.min);
    weightInput.max = String(lim.max);
    weightInput.value = String(converted);

    weightSlider.min = String(lim.min);
    weightSlider.max = String(lim.sliderMax);
    weightSlider.value = String(Math.min(lim.sliderMax, converted));

    weightUnitLabel.textContent = lim.label;
    weightRangeHint.textContent = `${lim.min} – ${lim.max} ${lim.label}`;

    updateUnitHints();
    render();
  }

  // Event listeners
  unitButtons.forEach((btn) => {
    btn.addEventListener("click", () => switchUnit(btn.dataset.unit));
  });

  weightInput.addEventListener("input", render);
  weightSlider.addEventListener("input", () => {
    weightInput.value = weightSlider.value;
    render();
  });

  exerciseButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = Number(btn.dataset.exercise);
      exerciseInput.value = String(val);
      syncExercisePills(val);
      render();
    });
  });

  exerciseInput.addEventListener("input", () => {
    syncExercisePills(Number(exerciseInput.value));
    render();
  });

  [optClimate, optCreatine].forEach((el) => el.addEventListener("change", render));

  // Keep pregnant & breastfeeding mutually exclusive for cleaner wellness UX
  optPregnant.addEventListener("change", () => {
    if (optPregnant.checked) optBreastfeeding.checked = false;
    render();
  });
  optBreastfeeding.addEventListener("change", () => {
    if (optBreastfeeding.checked) optPregnant.checked = false;
    render();
  });

  wakeTimeInput.addEventListener("change", render);
  sleepTimeInput.addEventListener("change", render);

  copyPlanBtn.addEventListener("click", async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(lastPlanText);
      } else {
        const area = document.createElement("textarea");
        area.value = lastPlanText;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
      copyPlanBtn.textContent = "Copied!";
      copyPlanBtn.classList.add("copied");
      if (typeof window.gtag === "function") {
        window.gtag("event", "copy_hydration_plan", { unit: currentUnit });
      }
      setTimeout(() => {
        copyPlanBtn.textContent = "Copy Plan";
        copyPlanBtn.classList.remove("copied");
      }, 1800);
    } catch (_err) {
      copyPlanBtn.textContent = "Copy failed";
      setTimeout(() => {
        copyPlanBtn.textContent = "Copy Plan";
      }, 1800);
    }
  });

  // Initial render
  updateUnitHints();
  render();
})();

/* ==========================================================
   CCT 컬러성격강점검사 — App Logic (v2)
   ========================================================== */

(function () {
  "use strict";

  // ---------- State ----------
  let shuffledQuestions = [];
  let currentIndex = 0;
  let answers = []; // { color, value } aligned with shuffledQuestions
  let userName = "";
  let verified = false;
  // 동점 처리용 강제선택 응답 (점수는 그대로, 순위·보완컬러만 정함 — js/cct-rank.js)
  //   rank: 순위 동점에서 고른 컬러 key (고른 순서대로)
  //   comp: 보완컬러 최종 동점에서 고른 컬러 key
  const emptyPicks = () => ({ rank: [], comp: null });
  let cctPicks = emptyPicks();
  let decodedCctPicks = null;

  // Simple access-code gate (replaces the earlier Instagram-follow upload check).
  // This is a soft, client-side-only gate — anyone reading the source can see the
  // code — but that's fine for this static-site use case.
  const CCT_ACCESS_CODE = "love"; // 청소년 버전 입장 코드

  // Optional: log each completed test to a Google Sheet via a Google Apps
  // Script Web App. Leave this empty to disable logging entirely (nothing is
  // sent anywhere). Paste your deployed Apps Script "Web app URL" here once
  // you've set it up — see the setup guide provided alongside this app.
  const GS_WEBHOOK_URL = "https://script.google.com/macros/s/AKfycbw7cwjYx_pNXHYEJAcHArACExeQ2OqxotMC5YHPrK3QaBFgzNNOGj4e6M9dUJrPB5F6zg/exec";

  // ---------- App variant ----------
  // "v1": the end user can download their own detailed PDF report immediately.
  // "v2": the PDF is NOT offered for self-download — the result screen instead
  // tells the user to visit a center in person to receive it, with Naver Map
  // links to each branch. In both variants the detailed PDF is still generated
  // automatically in the background and logged (see GS_WEBHOOK_URL above) so
  // the admin can always look it up later regardless of variant.
  const APP_VARIANT = "multi"; // "v1" | "v2" | "kids"(청소년) | "multi"(그림 버전)
  const KIDS_EDITION = APP_VARIANT === "kids" || APP_VARIANT === "multi";
  const MULTI_EDITION = APP_VARIANT === "multi";

  const CENTER_LOCATIONS = [
    { name: "럽리브 남양주점", url: "https://naver.me/GubsO7BA" },
    { name: "럽리브 춘천점", url: "https://naver.me/5pwdXIT5" },
  ];

  // ---------- DOM refs ----------
  const screenIntro = document.getElementById("screen-intro");
  const screenQuiz = document.getElementById("screen-quiz");
  const screenResult = document.getElementById("screen-result");

  const btnStart = document.getElementById("btnStart");
  const btnBack = document.getElementById("btnBack");
  const userNameInput = document.getElementById("userName");

  const progressFill = document.getElementById("progressFill");
  const qNumEl = document.getElementById("qNum");
  const qTotalEl = document.getElementById("qTotal");
  const quizCard = document.getElementById("quizCard");
  const quizQuestion = document.getElementById("quizQuestion");
  const quizScale = document.getElementById("quizScale");

  const resultWrap = document.getElementById("resultWrap");

  const accessCodeInput = document.getElementById("accessCode");
  const accessStatus = document.getElementById("accessStatus");

  // ---------- Init: color-wheel ring on intro ----------
  function buildColorRing() {
    const ring = document.getElementById("colorRing");
    if (!ring) return;
    const size = 132, r = 58, sw = 11;
    const cx = size / 2, cy = size / 2;
    const C = 2 * Math.PI * r;
    const n = CCT_COLORS.length;
    const gapFrac = 0.16; // fraction of each segment that is empty gap
    const segLen = (C / n) * (1 - gapFrac);
    const circles = CCT_COLORS.map((c, i) => {
      const offset = -(C / n) * i;
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${c.hex}" stroke-width="${sw}"
        stroke-linecap="round" stroke-dasharray="${segLen} ${C - segLen}" stroke-dashoffset="${offset}"
        transform="rotate(-90 ${cx} ${cy})"/>`;
    }).join("");
    ring.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="13 컬러 휠">${circles}</svg>`;
  }

  // ---------- Utils ----------
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function showScreen(el) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("is-active"));
    el.classList.add("is-active");
    window.scrollTo(0, 0);
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  // Picks the correct Korean particle for a word, so generated sentences read
  // naturally instead of falling back to the clumsy "은(는)" / "이(가)" form.
  // A Hangul syllable has a final consonant (받침) when its code point offset
  // from 가(U+AC00) is not an exact multiple of 28.
  function josa(word, withBatchim, withoutBatchim) {
    const s = String(word);
    const code = s.charCodeAt(s.length - 1);
    if (code < 0xac00 || code > 0xd7a3) return withoutBatchim; // non-Hangul tail
    return (code - 0xac00) % 28 !== 0 ? withBatchim : withoutBatchim;
  }

  // "으로" vs "로" needs its own helper: unlike 은/는, the ㄹ final consonant
  // (jongseong index 8) takes "로" just like a vowel ending does — 힘으로, but
  // 열정로가 아니라 열정으로 / 물로. josa()'s binary batchim test can't express that.
  function euro(word) {
    const s = String(word);
    const code = s.charCodeAt(s.length - 1);
    if (code < 0xac00 || code > 0xd7a3) return "로";
    const jong = (code - 0xac00) % 28;
    return jong === 0 || jong === 8 ? "로" : "으로";
  }

  function getContrastText(hex) {
    // returns readable ink color (white or dark) for a given background hex
    const num = parseInt(hex.replace("#", ""), 16);
    const r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.62 ? "#17161d" : "#ffffff";
  }

  // ---------- Shared color-section template (used on-screen + in PDF) ----------
  // Shared sub-pieces of a color's profile card. Split out so the PDF renderer
  // (below) can place the "intro" half and the "detail" half as two separate,
  // independently-fittable blocks — without this, a single ~190mm-tall card
  // regularly left 60-70mm of blank space at the bottom of a page whenever it
  // didn't quite fit what was left of the current page.
  function colorSectionHeroHTML(color, tagLabel) {
    const textColor = getContrastText(color.hex);
    const overlay = textColor === "#ffffff" ? "rgba(255,255,255,.22)" : "rgba(23,22,29,.10)";
    return `
      <div class="cs-hero" style="background:${color.hex};color:${textColor}">
        <span class="cs-tag" style="background:${overlay};color:${textColor}">${escapeHtml(tagLabel)}</span>
        <h3>${escapeHtml(color.ko)} · ${escapeHtml(color.strength)}</h3>
        <div class="cs-en">${escapeHtml(color.en)}</div>
        <p class="cs-tagline">${escapeHtml(color.core)}</p>
      </div>
    `;
  }

  // opts.comp: 보완 컬러 — 2026-10-08 선생님 요청으로 「건강할 때 / 과도할 때」 없이 컬러 설명만
  function colorSectionIntroBodyHTML(color, opts) {
    const comp = !!(opts && opts.comp);
    return `
      <p class="cs-summary">${escapeHtml(color.summary)}</p>
      ${comp ? "" : `<div class="cs-subhead">이 강점이 드러나는 모습</div>`}
    `;
  }

  function colorSectionDetailBodyHTML(color, opts) {
    const comp = !!(opts && opts.comp);
    const healthyItems = (color.healthy || []).map((h) => `<li>${escapeHtml(h)}</li>`).join("");
    const overuseItems = (color.overuse || []).map((h) => `<li>${escapeHtml(h)}</li>`).join("");
    const actionItems = (color.actions || []).map((h) => `<li>${escapeHtml(h)}</li>`).join("");
    return `
      ${comp ? "" : `<div class="cs-dual">
        <div class="dual-row">
          <div class="dual-label">건강할 때</div>
          <div class="dual-content"><ul>${healthyItems}</ul></div>
        </div>
        <div class="dual-row">
          <div class="dual-label">과도할 때</div>
          <div class="dual-content"><ul>${overuseItems}</ul></div>
        </div>
      </div>`}
      <div class="cs-example">
        <div class="cs-example-label">예시 · 이렇게 활용해보세요</div>
        <ul>${actionItems}</ul>
      </div>
      ${comp ? "" : `<div class="cs-growth"><span>💬</span><span>${escapeHtml(color.growthQuestion)}</span></div>`}
    `;
  }

  // On-screen version: hero + summary are always visible, and the long detail
  // half (건강할 때 / 과도할 때 / 예시 / 질문 — roughly 13 bullets per color)
  // sits behind a disclosure toggle. Expanded-by-default made the result page
  // ~2,800px of near-identical prose; collapsing the details cuts the initial
  // scroll roughly in half while keeping everything one tap away.
  function buildColorSectionScreenHTML(color, tagLabel, panelId, opts) {
    const comp = !!(opts && opts.comp);
    return `
      <div class="color-section">
        ${colorSectionHeroHTML(color, tagLabel)}
        <div class="cs-body">
          <p class="cs-summary">${escapeHtml(color.summary)}</p>
          <button type="button" class="cs-toggle js-toggle" aria-expanded="false" aria-controls="${panelId}" data-target="${panelId}">
            <span class="cs-toggle-label">${comp ? "활용 예시 보기" : "이 강점이 드러나는 모습 보기"}</span>
            <span class="cs-toggle-icon" aria-hidden="true">▾</span>
          </button>
          <div class="cs-details" id="${panelId}">
            ${colorSectionDetailBodyHTML(color, opts)}
          </div>
        </div>
      </div>
    `;
  }

  // PDF version: same visual content, but returned as TWO independent cards
  // (intro: hero+summary, detail: dual/example/growth) so the PDF's page-fill
  // logic can place them separately when the full card doesn't fit a gap.
  function buildColorSectionPdfParts(color, tagLabel, opts) {
    const intro = `
      <div class="color-section">
        ${colorSectionHeroHTML(color, tagLabel)}
        <div class="cs-body">${colorSectionIntroBodyHTML(color, opts)}</div>
      </div>
    `;
    const detail = `
      <div class="color-section">
        <div class="cs-body cs-body-continued">${colorSectionDetailBodyHTML(color, opts)}</div>
      </div>
    `;
    return [intro, detail];
  }

  // One continuous card — hero + summary + healthy/overuse/example in a single
  // .color-section. Used where the whole profile is placed as one unit (the
  // complement deep dive), so it doesn't show the seam between two stacked
  // cards that the intro/detail split produces.
  function buildColorSectionWholeHTML(color, tagLabel) {
    return `
      <div class="color-section">
        ${colorSectionHeroHTML(color, tagLabel)}
        <div class="cs-body">
          ${colorSectionIntroBodyHTML(color)}
          ${colorSectionDetailBodyHTML(color)}
        </div>
      </div>
    `;
  }

  // ---------- Quiz flow ----------
  function startQuiz() {
    userName = (userNameInput.value || "").trim().slice(0, 12);
    shuffledQuestions = shuffle(typeof CCT_QUESTIONS_SHORT !== "undefined" ? CCT_QUESTIONS_SHORT : CCT_QUESTIONS); // 청소년: 39문항
    answers = new Array(shuffledQuestions.length).fill(null);
    cctPicks = emptyPicks();
    currentIndex = 0;
    resultLogged = false; // allow a fresh retake to log its own new result
    pdfDocPromise = null; // and to build its own fresh PDF rather than reusing the old one
    qTotalEl.textContent = shuffledQuestions.length;
    quizCard.classList.remove("leaving");
    showScreen(screenQuiz);
    renderQuestion();
  }

  // (multi) 답 얼굴 그림
  function multiFace(kind) {
    const m = { yes: '<path d="M11,20 q9,9 18,0" stroke="#3A3650" stroke-width="3" fill="none" stroke-linecap="round"/>', mid: '<path d="M12,22 q8,4 16,0" stroke="#3A3650" stroke-width="3" fill="none" stroke-linecap="round"/>', no: '<path d="M12,23 h16" stroke="#3A3650" stroke-width="3" stroke-linecap="round"/>' }[kind] || "";
    const bg = { yes: "#FFD66B", mid: "#FFE9A8", no: "#E6E3EF" }[kind] || "#eee";
    return `<svg class="mq-face" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="${bg}"/><circle cx="14" cy="15" r="2.4" fill="#3A3650"/><circle cx="26" cy="15" r="2.4" fill="#3A3650"/>${m}</svg>`;
  }
  // (multi) 소리로 읽어 주기 — 휴대폰·PC의 음성 기능(Web Speech)
  // - 앱 안 브라우저(카카오톡·네이버 앱 등)는 음성이 막혀 있는 경우가 많아 안내를 띄움
  // - 크롬에서 cancel() 직후 speak()가 무시되는 문제 보완(잠깐 쉬었다 재생)
  // - 소리가 시작되지 않으면 화면에 안내
  const IN_APP_BROWSER = /KAKAOTALK|NAVER\(inapp|NAVER|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp|BAND\//i.test(navigator.userAgent || "");
  let speakVoices = [];
  let speakUtter = null; // 크롬에서 재생 중 객체가 정리되어 끊기는 문제 방지
  function loadSpeakVoices() {
    try { speakVoices = window.speechSynthesis ? window.speechSynthesis.getVoices() || [] : []; } catch (e) { speakVoices = []; }
  }
  if (MULTI_EDITION && "speechSynthesis" in window) {
    loadSpeakVoices();
    try { window.speechSynthesis.addEventListener("voiceschanged", loadSpeakVoices); } catch (e) { window.speechSynthesis.onvoiceschanged = loadSpeakVoices; }
  }
  function speakNotice(msg) {
    let el = document.getElementById("speakNotice");
    if (!el) {
      el = document.createElement("div");
      el.id = "speakNotice";
      el.className = "speak-notice";
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    el.innerHTML = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 5200);
  }
  function speakFailMessage() {
    return IN_APP_BROWSER
      ? "앱 안에서는 소리가 나오지 않을 수 있어요.<br>오른쪽 위 메뉴에서 <b>다른 브라우저로 열기</b>(크롬·사파리)를 눌러 주세요.<small>Please open this page in Chrome or Safari to listen.</small>"
      : "이 기기에서 소리가 나오지 않아요.<br>무음 모드와 볼륨을 확인해 주세요.<small>Check silent mode and volume.</small>";
  }
  function multiSpeak(text, lang, btn) {
    const L = lang || "ko-KR";
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      speakNotice(speakFailMessage());
      if (btn) btn.classList.add("is-off");
      return false;
    }
    try {
      const synth = window.speechSynthesis;
      if (!speakVoices.length) loadSpeakVoices();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = L; u.rate = 0.85; u.pitch = 1.05;
      const re = L === "en-US" ? /^en(-|_)?(US|GB)?/i : /^ko(-|_)?KR?/i;
      const v = speakVoices.find((x) => re.test(x.lang));
      if (v) u.voice = v;
      let started = false;
      u.onstart = () => { started = true; if (btn) btn.classList.remove("is-off"); };
      u.onerror = (ev) => {
        if (ev && (ev.error === "interrupted" || ev.error === "canceled")) return;
        if (btn) btn.classList.add("is-off");
        speakNotice(speakFailMessage());
      };
      speakUtter = u;
      const run = () => {
        try { if (synth.paused) synth.resume(); } catch (e) {}
        synth.speak(u);
        setTimeout(() => {
          if (!started && !synth.speaking && speakUtter === u) {
            if (btn) btn.classList.add("is-off");
            speakNotice(speakFailMessage());
          }
        }, 1800);
      };
      if (synth.speaking || synth.pending) {
        synth.cancel();
        setTimeout(run, 150); // 크롬: 취소 직후 바로 재생하면 무시되는 문제
      } else {
        run(); // 첫 재생은 터치 직후 바로(아이폰 정책)
      }
      return true;
    } catch (e) {
      if (btn) btn.classList.add("is-off");
      speakNotice(speakFailMessage());
      return false;
    }
  }
  // 앱 안 브라우저로 열었을 때 첫 화면에 한 번 안내
  if (MULTI_EDITION && IN_APP_BROWSER) {
    window.addEventListener("load", () => {
      if (document.getElementById("inappBanner")) return;
      const bn = document.createElement("div");
      bn.id = "inappBanner";
      bn.className = "inapp-banner";
      bn.innerHTML = "<span>🔊 <b>소리 듣기</b>를 쓰려면 오른쪽 위 메뉴에서 <b>다른 브라우저로 열기</b>(크롬·사파리)를 눌러 주세요.<small>To use audio, open this page in Chrome or Safari.</small></span><button type=\"button\" aria-label=\"닫기\">×</button>";
      bn.querySelector("button").addEventListener("click", () => bn.remove());
      document.body.appendChild(bn);
    });
  }

  function renderQuestion() {
    const q = shuffledQuestions[currentIndex];
    quizQuestion.textContent = q.text;
    if (MULTI_EDITION) {
      try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
      const pic = document.getElementById("quizPic");
      if (pic) pic.innerHTML = q.pic || "";
      const sp = document.getElementById("btnSpeak");
      if (sp) sp.onclick = () => { multiSpeak(q.text + " ... " + CCT_SCALE.map((o) => o.label).join(", "), "ko-KR", sp); };
      const en = document.getElementById("quizEn");
      if (en) en.textContent = q.en || "";
      const spe = document.getElementById("btnSpeakEn");
      if (spe) { spe.style.display = q.en ? "" : "none"; spe.onclick = () => { multiSpeak((q.en || "") + " ... " + CCT_SCALE.map((o) => o.en).join(", "), "en-US", spe); }; }
    }
    qNumEl.textContent = currentIndex + 1;

    const pct = (currentIndex / shuffledQuestions.length) * 100;
    progressFill.style.width = pct + "%";

    btnBack.disabled = currentIndex === 0;

    quizScale.innerHTML = "";
    const current = answers[currentIndex];

    CCT_SCALE.forEach((opt) => {
      const btn = document.createElement("button");
      btn.className = "scale-btn";
      btn.dataset.val = opt.value;
      if (current && current.value === opt.value) btn.classList.add("selected");
      btn.innerHTML = MULTI_EDITION && opt.face ? `${multiFace(opt.face)}<span>${opt.label}</span>${opt.en ? `<small class="mq-btn-en">${opt.en}</small>` : ""}` : `<span class="dot"></span><span>${opt.label}</span>`;
      if (MULTI_EDITION) btn.classList.add("mq-btn", "mq-" + opt.face);
      btn.addEventListener("click", () => selectAnswer(opt.value));
      quizScale.appendChild(btn);
    });
  }

  function selectAnswer(value) {
    const q = shuffledQuestions[currentIndex];
    answers[currentIndex] = { color: q.color, value };

    Array.from(quizScale.children).forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.val) === value);
      // Prevent rapid double/triple-clicks on the same question from queuing
      // up multiple advance/finish timers (which could otherwise fire the
      // Google Sheets logging call more than once for a single completion).
      btn.disabled = true;
    });

    setTimeout(() => {
      quizCard.classList.add("leaving");
      setTimeout(() => {
        if (currentIndex < shuffledQuestions.length - 1) {
          currentIndex++;
          renderQuestion();
          quizCard.classList.remove("leaving");
        } else {
          finishQuiz();
        }
      }, 220);
    }, 160);
  }

  btnBack.addEventListener("click", () => {
    if (currentIndex > 0) {
      quizCard.classList.add("leaving");
      setTimeout(() => {
        currentIndex--;
        renderQuestion();
        quizCard.classList.remove("leaving");
      }, 220);
    }
  });

  function finishQuiz() {
    progressFill.style.width = "100%";
    const scores = computeScores();
    runTieBreaks(scores, () => {
      renderResult(scores);
      showScreen(screenResult);
    });
  }

  // ---------- 동점 처리 (TOP1~3 순위 · 보완컬러) ----------
  // 점수로 순위·보완컬러가 정해지지 않을 때만 1문항씩 묻는다.
  // 대부분의 응답은 이 화면을 거치지 않고 바로 결과로 간다.
  function runTieBreaks(scores, done) {
    const rk = CCTRank.resolveRanking(scores, cctPicks.rank);
    if (rk.pending) {
      showTieBreak(rk.pending, (key) => {
        cctPicks.rank.push(key);
        runTieBreaks(scores, done);
      });
      return;
    }
    const cp = CCTRank.resolveComplement(rk.ranked[0].key, scores, rk.ranked, { pick: cctPicks.comp });
    if (cp.pending) {
      showTieBreak(cp.pending, (key) => {
        cctPicks.comp = key;
        runTieBreaks(scores, done);
      });
      return;
    }
    done();
  }

  let screenTie = null;
  function ensureTieScreen() {
    if (screenTie) return screenTie;
    screenTie = document.createElement("section");
    screenTie.id = "screen-tiebreak";
    screenTie.className = "screen screen--tiebreak";
    screenQuiz.insertAdjacentElement("afterend", screenTie);
    return screenTie;
  }

  function showTieBreak(pending, onPick) {
    const el = ensureTieScreen();
    const isComp = pending.type === "complement";
    // 색상명은 숨기고 문장만, 순서도 섞어서 보여준다 (색 선호가 아닌 '나와 가까운 모습'을 고르도록).
    const keys = shuffle(pending.keys);
    const many = keys.length > 2;
    const title = isComp
      ? "지금 나에게 조금 더 필요할 것 같은 강점을 골라 주세요."
      : many
        ? "이 가운데 평소의 나와 가장 비슷한 것을 골라 주세요."
        : "둘 중에서 평소의 나와 더 비슷한 것을 골라 주세요.";
    const sub = isComp
      ? "가장 큰 강점과 함께 쓰면 좋은 컬러를 정하려고 물어보는 거예요."
      : "점수가 똑같은 강점이 있어서 순서를 정하려고 물어보는 거예요. 점수는 바뀌지 않아요.";
    const letters = "ABCDEFGHIJKLM";
    const MT = MULTI_EDITION && window.MULTI_TIE;
    const opts = MT ? keys.map((k, i) => `
        <button type="button" class="tb-option mq-tb" data-key="${k}" aria-pressed="false">
          <span class="mq-tb-pic">${(MT[k] || {}).pic || ""}</span>
          <span class="tb-text">${escapeHtml((MT[k] || {}).text || "")}${(MT[k] || {}).en ? `<small class="mq-en-s">${escapeHtml(MT[k].en)}</small>` : ""}</span>
        </button>`).join("") : keys
      .map((k, i) => {
        const text = (isComp ? CCT_BALANCE_STATEMENTS : CCT_TIE_STATEMENTS)[k] || "";
        return `
        <button type="button" class="tb-option" data-key="${k}" aria-pressed="false">
          <span class="tb-letter">${letters[i]}</span>
          <span class="tb-text">${escapeHtml(text)}</span>
        </button>`;
      })
      .join("");
    const mTitle = isComp ? "나에게 더 필요한 그림을 하나 골라요." : "나와 더 비슷한 그림을 하나 골라요.";
    const mSub = isComp ? "함께 쓰면 좋은 컬러를 정하려고 물어봐요." : "점수가 같아서 한 번 더 물어봐요.";
    el.innerHTML = `
      <div class="tb-wrap${MT ? " mq-tbwrap" : ""}">
        <div class="tb-kicker">하나만 더!</div>
        <h2 class="tb-title">${MT ? mTitle : title}</h2>${MT ? `<p class="mq-en-s mq-en-c">${isComp ? "Pick the picture you need more." : "Pick the picture that is more like you."}</p>` : ""}
        <p class="tb-sub">${MT ? mSub : sub}</p>
        <div class="tb-options">${opts}</div>
        <button type="button" class="btn btn-primary tb-confirm" disabled>
          선택 완료
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M5 12h14m0 0l-6-6m6 6l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>`;
    let chosen = null;
    const confirm = el.querySelector(".tb-confirm");
    el.querySelectorAll(".tb-option").forEach((btn) => {
      btn.addEventListener("click", () => {
        chosen = btn.dataset.key;
        el.querySelectorAll(".tb-option").forEach((b) => {
          const on = b === btn;
          b.classList.toggle("is-selected", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        confirm.disabled = false;
      });
    });
    confirm.addEventListener("click", () => {
      if (!chosen) return;
      confirm.disabled = true;
      onPick(chosen);
    });
    showScreen(el);
  }

  // 보완컬러 선택 근거 — 결과지·시트에 같은 문장을 쓴다.
  // v3test_02: 옛 보완컬러 정의 문장("낮은 점수의 컬러를 의미하지 않습니다")은 실제 선정 방식과 맞지 않아 쓰지 않음 → CCT_BAL_DEF (cct-interp.js)
  function complementReasonText(top1, comp) {
    const c = comp.chosen;
    const o = comp.other;
    if (!c || !o) return "";
    const f = (v) => Number(v).toFixed(1);
    const candNames = (CCT_COMPLEMENT_MAP[top1.key] || []).map((k) => cctColorByKey(k).ko).join("·");
    const cand = `${top1.ko}의 균형 후보는 ${candNames}${josa(candNames, "이에요", "예요")}.`;
    const info = comp.info || {};
    const dom = (k) => (info.domains || []).find((d) => d.key === k) || {};
    switch (comp.step) {
      case 1:
        return `${cand} 두 후보의 점수(${c.ko} ${f(c.score)} · ${o.ko} ${f(o.score)}) 차이가 0.4 이상이어서, 상대적으로 덜 사용하고 있는 ${c.ko}${josa(c.ko, "을", "를")} 균형컬러로 정했어요.`;
      case 2:
        return `${cand} 두 후보의 점수(${c.ko} ${f(c.score)} · ${o.ko} ${f(o.score)})가 비슷해 각 후보가 속한 강점영역의 평균을 비교했어요. '${dom(c.key).domain}' ${CCTRank.fmt2(dom(c.key).avg)}점이 '${dom(o.key).domain}' ${CCTRank.fmt2(dom(o.key).avg)}점보다 낮아, 그 영역의 ${c.ko}${josa(c.ko, "을", "를")} 균형컬러로 정했어요.`;
      case 3:
        return `${cand} 두 후보의 점수와 강점영역 평균이 같아, 이미 TOP3 강점인 ${o.ko} 대신 ${c.ko}${josa(c.ko, "을", "를")} 균형컬러로 정했어요.`;
      case 4:
        return `${cand} 두 후보의 점수와 강점영역 평균이 같아, 직접 고른 '${CCT_BALANCE_STATEMENTS[c.key] || ""}'에 따라 ${c.ko}${josa(c.ko, "을", "를")} 균형컬러로 정했어요.`;
      default:
        return `${cand} 두 후보의 점수와 강점영역 평균이 같아, 기본 순서에 따라 ${c.ko}${josa(c.ko, "을", "를")} 균형컬러로 정했어요.`;
    }
  }

  function tieNotesHTML(scores) {
    const notes = rankTieNotes(scores);
    if (!notes.length) return "";
    return `<div class="tie-note">${notes.map((t) => `<p>※ ${escapeHtml(t)}</p>`).join("")}</div>`;
  }

  // 순위 동점 처리 설명 (TOP3에 영향을 준 동점만)
  function rankTieNotes(scores) {
    const rk = CCTRank.resolveRanking(scores, cctPicks.rank, { fallback: true });
    return rk.notes.map((n) => {
      const nm = (k) => cctColorByKey(k).ko;
      const names = n.keys.map(nm).join("·");
      const parts = [];
      n.steps.forEach((st) => {
        if (st.type === "domain") {
          const items = st.items.map((it) => `${nm(it.key)} '${it.domain}' ${CCTRank.fmt2(it.avg)}`).join(", ");
          parts.push(`강점영역 평균(${items})`);
        } else if (st.type === "choice") {
          parts.push(`직접 고른 대표문장(${nm(st.pick)})`);
        } else {
          parts.push(`기본 순서(${nm(st.pick)})`);
        }
      });
      return `${names} 컬러가 ${n.score.toFixed(1)}점으로 같아 순위를 따로 정했어요 (점수는 그대로 · 기준: ${parts.join(" → ")}).`;
    });
  }

  // ---------- Scoring ----------
  function computeScores() {
    const sums = {};
    const counts = {};
    CCT_COLORS.forEach((c) => { sums[c.key] = 0; counts[c.key] = 0; });
    answers.forEach((a) => {
      if (!a) return;
      sums[a.color] += a.value;
      counts[a.color] += 1;
    });
    const avg = {};
    CCT_COLORS.forEach((c) => {
      avg[c.key] = counts[c.key] ? sums[c.key] / counts[c.key] : 0;
    });
    return avg; // { RED: 4.2, ORANGE: 3.1, ... } on 1-5 scale
  }

  // 점수(score)와 순위(rank)는 따로 둔다 — 동점이어도 점수는 바꾸지 않는다.
  // 강제선택은 runTieBreaks()에서 이미 끝났으므로 여기서는 묻지 않는다
  // (예전 결과 링크처럼 응답이 없으면 기본 컬러 순서로 정함).
  function getRanked(scores) {
    return CCTRank.resolveRanking(scores, cctPicks.rank, { fallback: true }).ranked;
  }

  // 보완컬러: TOP1의 보완 후보 2개 중 — 점수 차이 0.4↑ → 강점영역 평균 → TOP3 여부 → 강제선택
  // (cct-rank.js). 강제선택 응답은 결과지의 TOP1 기준일 때만 쓴다.
  function getComplement(top1Key, scores, ranked) {
    const rk = ranked || getRanked(scores);
    const isReportTop1 = rk[0] && rk[0].key === top1Key;
    return CCTRank.resolveComplement(top1Key, scores, rk, {
      pick: isReportTop1 ? cctPicks.comp : null,
      fallback: true,
    });
  }

  // ---------- Result rendering (on-screen, section-style) ----------
  // ---------- Optional: log completed result to Google Sheets ----------
  let resultLogged = false; // one-shot guard: never log the same completion twice
  // Automatically logs every completed test to the admin's Google Sheet AND
  // attaches the full detailed PDF (saved to the admin's Drive by the Apps
  // Script, linked from the sheet row) — regardless of app variant, so the
  // admin can always look up who took the test and see their exact result,
  // even in the v2 variant where the end user themselves never sees a
  // download button.
  // ---- Result logging: two phases, on purpose ----
  // The detailed PDF now runs to 8 pages, each rendered through html2canvas,
  // plus a footer pass per page. On a phone — especially inside the KakaoTalk
  // webview — that build takes tens of seconds. The old code awaited the whole
  // PDF and only THEN sent anything, so if the reader closed the screen, handed
  // off to another browser, or the webview was memory-killed mid-build, the
  // result was never recorded at all and there was no trace of why.
  //
  // Phase 1 fires immediately with everything except the PDF, via sendBeacon so
  // it survives the page being unloaded. Phase 2 sends the PDF afterwards and
  // fills the same row in. A failed PDF now costs the PDF link only — never
  // the record that the test happened.
  const PDF_LOG_MAX_BYTES = 7 * 1024 * 1024; // Apps Script rejects very large POST bodies

  function newResultId() {
    return "R" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // Fire-and-forget POST, but readable when the browser lets us read it.
  //
  // `beacon` uses navigator.sendBeacon, which the browser completes even after
  // the page goes away — but it caps the body at ~64KB, so only the small
  // phase-1 payload may use it.
  //
  // Otherwise we first try an ordinary (readable) request: text/plain keeps it a
  // "simple" CORS request, so no preflight, and Apps Script's redirect target
  // does send Access-Control-Allow-Origin. When that works we can see the
  // status and the script's own reply in the console — which is the only way
  // a silent logging failure ever becomes visible. If reading is blocked we
  // re-send with mode:"no-cors" (write-only). A re-send is safe because the
  // Apps Script keys every write on resultId and ignores repeats.
  async function postToWebhook(payload, opts) {
    const body = JSON.stringify(payload);
    const headers = { "Content-Type": "text/plain;charset=utf-8" };
    const label = `[CCT] 결과 기록 (${payload.phase || "?"})`;

    if (opts && opts.beacon) {
      // 1차(작은 결과 줄)는 sendBeacon으로 보내고, 2026-10-18부터 일반 요청으로 한 번 더 보낸다.
      // 10/12 강의(25명 동시 완료)에서 1차가 유실된 사례가 있었기 때문. Apps Script가
      // 결과ID로 중복을 걸러 내므로 시트에 줄이 두 번 생기지 않는다.
      try {
        if (navigator.sendBeacon) {
          const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
          if (navigator.sendBeacon(GS_WEBHOOK_URL, blob)) console.info(`${label} — sendBeacon 전송 (${body.length}B)`);
        }
      } catch (e) {
        /* fall through */
      }
      return true;
    }

    // 2차(PDF): 읽을 수 있는 요청 → 막히면 no-cors 재전송. 네트워크 오류면 3초 뒤 한 번 더.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(GS_WEBHOOK_URL, { method: "POST", headers, body, redirect: "follow" });
        const text = await res.text();
        console.info(`${label} — HTTP ${res.status}: ${text.slice(0, 200)}`);
        if (res.ok) return true;
      } catch (err) {
        console.warn(`${label} — 응답을 읽지 못함, 재전송합니다:`, err && err.message);
      }
      try {
        await fetch(GS_WEBHOOK_URL, { method: "POST", mode: "no-cors", headers, body });
        return true;
      } catch (e) {
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
    return false;
  }


  // ---------- 저장 안정화 2차 (2026-10-31) ----------
  // ① 휴대폰에 먼저 보관(outbox) → 서버가 '받았다'고 답하면 지움. 답이 없으면 간격을 늘려 다시 보내고,
  //    창을 닫았어도 다음에 이 사이트를 열 때 자동으로 다시 보낸다(같은 결과ID는 시트에서 한 줄만 남음).
  // ② 결과 링크(?r=)를 함께 보내 시트 "결과 링크" 열에 남긴다 — PDF가 빠져도 같은 결과지를 다시 만들 수 있다.
  // ③ 서버의 답을 읽어 '저장 완료'를 확인하고, 끝내 확인이 안 되면 [다시 저장하기]를 보여 준다.
  // ④ 확인 전송은 0.5~3초 사이로 흩뜨려, 강의처럼 여러 명이 동시에 끝내도 요청이 한꺼번에 몰리지 않게 한다.
  const OUTBOX_KEY = "cctLogOutbox_v1";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function outboxRead() {
    try { const a = JSON.parse(localStorage.getItem(OUTBOX_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function outboxWrite(list) {
    try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(list.slice(-20))); } catch (e) { /* 저장 공간 없음 — 무시 */ }
  }
  function outboxPut(meta) {
    const list = outboxRead().filter((x) => x && x.meta && x.meta.resultId !== meta.resultId);
    list.push({ meta, at: Date.now(), tries: 0 });
    outboxWrite(list);
  }
  function outboxDrop(id) { outboxWrite(outboxRead().filter((x) => x && x.meta && x.meta.resultId !== id)); }
  // 읽을 수 있는 요청: "ok"(스크립트가 받았다고 답함) / "busy"·"error"(받지 못했다고 답함) / "unknown"(답을 못 읽음)
  async function postReadable(payload) {
    try {
      const res = await fetch(GS_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
        redirect: "follow",
      });
      const text = await res.text();
      let j = null;
      try { j = JSON.parse(text); } catch (e) { /* not json */ }
      if (j && j.ok) return "ok";
      if (j) return j.busy ? "busy" : "error";
      return "unknown";
    } catch (e) {
      return "unknown";
    }
  }
  // 1차 기록을 '받았다'는 답이 올 때까지 최대 5번 (약 2·4·8·16초 간격 + 흔들기)
  async function deliverMeta(meta) {
    let last = "unknown";
    for (let i = 0; i < 5; i++) {
      await sleep(i === 0 ? 500 + Math.random() * 2500 : 2 ** i * 1000 + Math.random() * 1500);
      last = await postReadable(meta);
      console.info(`[CCT] 결과 기록 확인 ${i + 1}회차: ${last}`);
      if (last === "ok") { outboxDrop(meta.resultId); return "ok"; }
    }
    return last;
  }
  // 예전에 보내지 못한 결과를 다시 보낸다 (페이지를 열 때 한 번). 14일이 지났거나 10번 넘게 실패한 것은 버린다.
  async function flushOutbox() {
    if (!GS_WEBHOOK_URL) return;
    const list = outboxRead();
    for (const it of list) {
      if (!it || !it.meta) continue;
      if (Date.now() - (it.at || 0) > 14 * 864e5 || (it.tries || 0) >= 10) { outboxDrop(it.meta.resultId); continue; }
      const r = await postReadable(Object.assign({}, it.meta, { phase: "meta", resent: true }));
      if (r === "ok") outboxDrop(it.meta.resultId);
      else {
        const L = outboxRead();
        const x = L.find((y) => y && y.meta && y.meta.resultId === it.meta.resultId);
        if (x) { x.tries = (x.tries || 0) + 1; outboxWrite(L); }
      }
      await sleep(800);
    }
  }
  function safeResultUrl(scores) {
    try { return buildResultUrl(scores, userName) || ""; } catch (e) { return ""; }
  }
  // 1차 기록 전체 흐름: 보관 → 즉시 sendBeacon(창을 닫아도 전송) → 흩뜨린 뒤 확인될 때까지 재전송
  function startMetaDelivery(meta) {
    outboxPut(meta);
    postToWebhook(meta, { beacon: true });
    return deliverMeta(meta);
  }
  async function finishSaveNotice(metaPromise, meta) {
    const r = await metaPromise;
    if (r === "ok") { showSaveNotice("done"); return; }
    showSaveNotice("retry", meta);
  }

  // ---------- 결과 저장 안내 (2026-10-18) ----------
  // PDF는 휴대폰에서 만드는 데 수십 초가 걸린다. 그 사이 화면을 닫으면 결과지가 Drive에
  // 저장되지 않으므로(10/8·10/12 사례), 저장이 끝날 때까지 안내를 띄우고 닫기 전에 한 번 묻는다.
  let saveNoticeTimer = null;
  function guardUnload(e) {
    e.preventDefault();
    e.returnValue = "";
    return "";
  }
  function showSaveNotice(state, meta) {
    let el = document.getElementById("saveNotice");
    if (!el) {
      el = document.createElement("div");
      el.id = "saveNotice";
      el.className = "save-notice";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
    }
    clearTimeout(saveNoticeTimer);
    if (state === "saving") {
      el.innerHTML = `<span class="save-notice-spin"></span><span>결과를 저장하고 있어요. 잠시만 이 화면을 닫지 말아 주세요.</span>`;
      el.className = "save-notice is-on";
      window.addEventListener("beforeunload", guardUnload);
      return;
    }
    window.removeEventListener("beforeunload", guardUnload);
    if (state === "retry") {
      el.innerHTML = `<span>결과 저장을 아직 확인하지 못했어요. 인터넷 연결을 확인한 뒤 눌러 주세요.</span><button type="button" class="save-notice-btn">다시 저장하기</button>`;
      el.className = "save-notice is-on is-retry";
      const btn = el.querySelector(".save-notice-btn");
      if (btn && meta) btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "저장하는 중…";
        const r = await postReadable(meta);
        if (r === "ok") { outboxDrop(meta.resultId); showSaveNotice("done"); }
        else { btn.disabled = false; btn.textContent = "다시 저장하기"; }
      });
      return;
    }
    if (state === "done") {
      el.innerHTML = `<span class="save-notice-ok">✓</span><span>결과가 저장되었어요.</span>`;
      el.className = "save-notice is-on is-done";
      saveNoticeTimer = setTimeout(() => (el.className = "save-notice"), 2500);
      return;
    }
    el.className = "save-notice";
  }

  // (2026-11-04) 문항별 응답 — data.js 문항 순서(01~65)대로 한 글자씩(1~5), 묻지 않은 문항은 "-".
  // 시트 「문항응답」 탭에 저장되어 문항 신뢰도 분석(analyzeItems)에 쓰입니다.
  function itemAnswerString() {
    try {
      return CCT_QUESTIONS.map((q) => {
        const i = shuffledQuestions.indexOf(q);
        const a = i >= 0 ? answers[i] : null;
        return a && a.value >= 1 && a.value <= 5 ? String(a.value) : "-";
      }).join("");
    } catch (e) {
      return "";
    }
  }

  async function autoLogResult(scores, ranked, comp) {
    if (!GS_WEBHOOK_URL) return; // logging disabled
    if (resultLogged) return;
    resultLogged = true;
    const boostSt = await getBoostStatus().catch(() => null); // ④ 글자 확대 감지 결과를 "버전" 열에 함께 기록

    const resultId = newResultId();
    const meta = {
      resultId,
      phase: "meta",
      name: userName || "",
      completedAt: new Date().toISOString(),
      appVariant: APP_VARIANT + boostTag(boostSt),
      top1: `${ranked[0].ko}(${ranked[0].en})`,
      top2: `${ranked[1].ko}(${ranked[1].en})`,
      top3: `${ranked[2].ko}(${ranked[2].en})`,
      complement: `${comp.chosen.ko}(${comp.chosen.en})`,
      // 점수(scores)는 원점수 그대로, 순위는 따로 — 동점이면 같은 점수에 다른 순위
      ranks: ranked.reduce((obj, c) => {
        obj[c.key] = c.rank;
        return obj;
      }, {}),
      rankText: ranked.map((c) => `${c.rank}.${c.ko} ${Number(c.score).toFixed(1)}`).join(" · "),
      tieNote: rankTieNotes(scores).concat([`균형: ${complementReasonText(ranked[0], comp)}`]).join(" / "),
      scores: CCT_COLORS.reduce((obj, c) => {
        obj[c.key] = scores[c.key];
        return obj;
      }, {}),
      resultUrl: safeResultUrl(scores),
      items: itemAnswerString(),
    };
    // Phase 1 — the row itself. Sent before the PDF build starts.
    showSaveNotice("saving");
    const metaDone = startMetaDelivery(meta);

    // Phase 2 — the PDF, attached to the row created above.
    try {
      const { pdfBase64 } = await getPdfDoc(scores, ranked);
      const bytes = Math.round((pdfBase64.length * 3) / 4);
      if (bytes > PDF_LOG_MAX_BYTES) {
        await postToWebhook(Object.assign({}, meta, {
          phase: "pdf",
          pdfError: `PDF 용량 초과 (${(bytes / 1048576).toFixed(1)}MB)`,
        }));
        await finishSaveNotice(metaDone, meta);
        return;
      }
      const sent = await postToWebhook(Object.assign({}, meta, { phase: "pdf", pdfBytes: bytes, pdfBase64 }));
      await finishSaveNotice(metaDone, meta);
    } catch (err) {
      console.warn("결과 PDF 전송 실패:", err);
      await postToWebhook(Object.assign({}, meta, {
        phase: "pdf",
        pdfError: String((err && err.message) || err).slice(0, 200),
      }));
      await finishSaveNotice(metaDone, meta);
    }
  }

  function buildResultActionsHTML() {
    if (APP_VARIANT === "v2") {
      // v2: no self-service PDF download — direct the user to visit a center
      // in person, where the (already auto-generated) detailed PDF is provided.
      const centerButtons = CENTER_LOCATIONS.map(
        (loc) => `
          <a class="btn btn-secondary btn-center" href="${loc.url}" target="_blank" rel="noopener noreferrer">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 21s7-7.2 7-12a7 7 0 10-14 0c0 4.8 7 12 7 12z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="9" r="2.5" stroke="currentColor" stroke-width="2"/></svg>
            ${escapeHtml(loc.name)} 지도 보기
          </a>
        `
      ).join("");
      return `
        <div class="center-notice">
          <div class="center-notice-title">상세 결과 PDF는 센터 방문 시 제공돼요</div>
          <p>13개 컬러 전체 프로파일과 상세 해석이 담긴 리포트는 온라인으로 바로 받아보실 수 없고, 아래 센터에서 진단 예약을 하고 센터로 방문하시면 안내받으실 수 있어요.</p>
        </div>
        <div class="result-actions">
          ${centerButtons}
          <button class="btn btn-secondary" id="btnRetry">다시 검사하기</button>
        </div>
      `;
    }

    // v1 (default): the user can download their own detailed PDF right away.
    return `
      <div class="result-actions">
        <button class="btn btn-primary" id="btnPdf">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          ${KIDS_EDITION ? "결과지(PDF) 받기" : "상세 결과 PDF 다운로드"}
        </button>
        <button class="btn btn-secondary" id="btnRetry">${KIDS_EDITION ? "처음부터 다시 하기" : "다시 검사하기"}</button>
      </div>
      <div class="toast" id="toast">${KIDS_EDITION ? "결과지를 만들고 있어요…" : "PDF를 생성하고 있어요…"}</div>
    `;
  }

  function renderResult(scores) {
    if (KIDS_EDITION) return renderKidsResult(scores);
    resetUsed();
    const ranked = getRanked(scores);
    const top1 = ranked[0];
    const comp = getComplement(top1.key, scores, ranked);
    // Fire-and-forget: builds the PDF and logs it to the admin's Google Sheet/
    // Drive in the background. Runs for BOTH variants, and never blocks or
    // breaks the result screen if it fails (see autoLogResult's own try/catch).
    autoLogResult(scores, ranked, comp);

    const resultNote =
      APP_VARIANT === "v2"
        ? `본 결과는 자기보고 기반 성격강점 프로파일이며<br/>정신건강·성격장애를 진단하는 임상 도구가 아니에요.`
        : `본 결과는 자기보고 기반 성격강점 프로파일이며<br/>정신건강·성격장애를 진단하는 임상 도구가 아니에요.<br/>
        13개 컬러 전체 프로파일과 상세 해석은<br/>아래 PDF 리포트에서 확인하실 수 있어요.`;

    const ctaLabel = APP_VARIANT === "v2" ? "센터 방문 안내 보기" : "상세 결과 PDF 다운로드";

    const html = `
      <div class="result-doc-title">CCT 컬러성격강점검사 분석 결과</div>

      <div class="result-hero">
        <p class="lead">${userName ? escapeHtml(userName) + "님의" : "나의"} 강점 컬러는</p>
        <h1 style="color:${top1.hex}">${top1.ko}</h1>
        <p class="strength-name">${top1.strength} · ${top1.en}</p>
      </div>

      <section class="rs-block">
        <h2 class="rs-title">한눈에 보는 내 결과</h2>
        <div class="quick-grid">${buildQuickCardsHTML(ranked, comp)}</div>
        ${buildQuickFactsHTML(ranked, comp, "아래에서 13개 컬러 전체 프로파일과 상세 해석을 확인하실 수 있어요.", scores)}
      </section>

      <section class="rs-block">
        <h2 class="rs-title">13개 컬러 프로파일</h2>
        <div class="rs-radar-card">${buildRadarChartHTML(scores)}</div>
        <button type="button" class="rs-toggle js-toggle" aria-expanded="false" aria-controls="rsScores" data-target="rsScores">
          <span class="cs-toggle-label">컬러별 상세 점수 보기</span>
          <span class="cs-toggle-icon" aria-hidden="true">▾</span>
        </button>
        <div class="rs-panel" id="rsScores">
          <div class="bar-chart">${ranked.map((c, i) => buildScoreBarRowHTML(c, i)).join("")}</div>
        </div>
      </section>

      <section class="rs-block">
        <h2 class="rs-title">핵심 강점 컬러</h2>
        ${buildColorSectionScreenHTML(top1, "핵심 강점 컬러", "rsTop1")}
      </section>

      <section class="rs-block" id="rsComplement">
        <h2 class="rs-title">균형 컬러</h2>
        <p class="rs-note">${escapeHtml(balanceIsHigh(ranked, comp) ? BAL_DEF_HIGH : BAL_DEF)}</p>
        <div class="color-section">${colorSectionHeroHTML(comp.chosen, "균형 컬러 · 함께 써 볼 자원")}<div class="cs-body">${buildBalanceGuideHTML(ranked, comp, scores)}</div></div>
      </section>

      <p class="result-note">
        ${resultNote}
      </p>

      ${buildResultActionsHTML()}

      <div class="rs-cta-bar" id="rsCtaBar">
        <button type="button" class="btn btn-primary" id="btnCta">${ctaLabel}</button>
      </div>
    `;

    resultWrap.innerHTML = html;

    document.getElementById("btnRetry").addEventListener("click", resetApp);
    const btnPdf = document.getElementById("btnPdf");
    if (btnPdf) btnPdf.addEventListener("click", (e) => downloadPdf(scores, ranked, e.currentTarget));

    bindDisclosureToggles(resultWrap);
    fitRadarToWidth(resultWrap);
    bindResultCta(scores, ranked);

    if (!renderResult._resizeBound) {
      renderResult._resizeBound = true;
      window.addEventListener("resize", () => fitRadarToWidth(resultWrap));
    }
  }

  // Expand/collapse handlers for every .js-toggle in the result screen.
  function bindDisclosureToggles(root) {
    root.querySelectorAll(".js-toggle").forEach((btn) => {
      btn.addEventListener("click", () => {
        const panel = document.getElementById(btn.dataset.target);
        if (!panel) return;
        const open = panel.classList.toggle("is-open");
        btn.classList.toggle("is-open", open);
        btn.setAttribute("aria-expanded", open ? "true" : "false");
        const label = btn.querySelector(".cs-toggle-label");
        if (label) label.textContent = label.textContent.replace(open ? "보기" : "접기", open ? "접기" : "보기");
      });
    });
  }

  // The radar chart is authored at a fixed 356px square (it has to be, because
  // its labels are absolutely positioned at computed coordinates). On narrow
  // phones that overflows the 24px-padded column, so scale the whole thing down
  // to fit and shrink its container to match the scaled height.
  //
  // NOTE renderResult() runs while #screen-result is still display:none (see
  // finishQuiz: render first, then showScreen), so on the first call every
  // measurement is 0. Retry on subsequent frames until the element actually has
  // a width, and re-fit on resize/orientation change.
  function fitRadarToWidth(root, attempt) {
    const card = root.querySelector(".rs-radar-card");
    const wrap = card && card.querySelector(".radar-wrap");
    if (!card || !wrap) return;

    const natural = wrap.offsetWidth || 356;
    const available = card.clientWidth - 16; // card's own horizontal padding
    if (available <= 0) {
      // not laid out yet — try again next frame (bounded, so a permanently
      // hidden screen can never spin forever)
      const next = (attempt || 0) + 1;
      if (next < 30) requestAnimationFrame(() => fitRadarToWidth(root, next));
      return;
    }

    const scale = Math.min(1, available / natural);
    wrap.style.transformOrigin = "top center";
    wrap.style.transform = scale < 1 ? `scale(${scale})` : "";
    card.style.height = Math.round(natural * scale) + 16 + "px";
  }

  // Floating bottom CTA: gives the primary action a permanent home on a page
  // that is otherwise several screens tall. It hides itself once the real
  // action buttons at the bottom scroll into view, so the two never stack up.
  function bindResultCta(scores, ranked) {
    const bar = document.getElementById("rsCtaBar");
    const cta = document.getElementById("btnCta");
    const actions = resultWrap.querySelector(".result-actions");
    if (!bar || !cta) return;

    cta.addEventListener("click", (e) => {
      if (APP_VARIANT === "v2") {
        const target = resultWrap.querySelector(".center-notice") || actions;
        if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        downloadPdf(scores, ranked, e.currentTarget);
      }
    });

    if (actions && "IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => entries.forEach((en) => bar.classList.toggle("is-hidden", en.isIntersecting)),
        { threshold: 0.1 }
      );
      io.observe(actions);
    }
  }

  // ---------- Detailed PDF report ----------
  // Shared by the profile page's quick summary AND the later "6대 상위
  // 강점영역" flexible block, so both always agree on the same ranking.
  // ---------- v3test_02 (2026-10-28) · CCT 해석 개선 ----------
  // 같은 데이터 문장이 여러 쪽에 반복되지 않도록 "이미 쓴 문장"을 기록한다 (결과지를 만들 때마다 resetUsed()).
  let usedLines = new Set();
  function resetUsed() { usedLines = new Set(); }
  function useLine(t) { if (t) usedLines.add(t); return t; }
  // arr에서 아직 안 쓴 문장을 n개까지 (skip = 건너뛸 번호)
  function takeLines(arr, n, skip) {
    const out = [];
    (arr || []).forEach((t, i) => {
      if (out.length >= n || !t || usedLines.has(t) || (skip && skip.indexOf(i) !== -1)) return;
      out.push(useLine(t));
    });
    return out;
  }
  function f1(v) { return Number(v).toFixed(1); }
  function cmpKo(k) { return cctColorByKey(k).ko; }
  function joinKo(list) { return list.join("·"); }
  // 따옴표·괄호로 끝나는 말에도 조사를 맞게
  function jq(w, a, b) { const s = String(w).replace(/[’'”"」)\]]+$/, ""); return w + josa(s, a, b); }
  const remedyIdx = (k) => ((typeof CCT_REMEDY !== "undefined" && CCT_REMEDY[k]) || []).filter((x) => x != null);
  const relIdx = (k) => (typeof CCT_REL !== "undefined" && CCT_REL[k]) || { h: [], a: [] };
  function balLink(t1, cp) { return (typeof CCT_BAL_LINK !== "undefined" && CCT_BAL_LINK[t1 + ">" + cp]) || null; }
  const BAL_DEF = typeof CCT_BAL_DEF !== "undefined" ? CCT_BAL_DEF : "";
  const BAL_DEF_HIGH = "균형컬러는 대표 강점이 지나치게 쓰이거나 한 가지 방식으로만 쓰일 때, 그 강점을 더 유연하게 쓰도록 함께 살펴보는 또 하나의 성격 자원이에요. CCT에서는 대표 강점마다 균형 후보 두 가지를 정해 두고 그중 하나를 제안해요. 이번 결과에서는 균형 컬러도 이미 높게 나타나, 새로 채울 부분이 아니라 이미 가진 힘을 대표 강점과 이어서 쓰는 방법을 살펴봐요.";

  // 점수 분포 읽기 (0.2점 = 다섯 문항 중 한 문항에서 1점 차이)
  function distParagraph(ranked) {
    const t1 = ranked[0], t2 = ranked[1];
    const scores = ranked.map((c) => c.score);
    const gap = Math.round((t1.score - t2.score) * 10) / 10;
    const q10 = (v) => Math.round(v * 10);
    const near = ranked.filter((c) => q10(c.score) >= q10(t1.score) - 2).length;
    const range = Math.round((Math.max(...scores) - Math.min(...scores)) * 10) / 10;
    const nm = (c) => `<b>${escapeHtml(c.ko)} · ${escapeHtml(c.strength)}</b>`;
    let s;
    if (gap >= 0.4) {
      s = `가장 높게 나타난 강점은 ${nm(t1)}${josa(t1.strength, "이에요", "예요")}(${f1(t1.score)}점). 다음 강점인 ${escapeHtml(t2.ko)}(${f1(t2.score)}점)보다 ${f1(gap)}점 높아, 이번 결과에서는 ${escapeHtml(jq(t1.core, "이", "가"))} 가장 뚜렷하게 드러났어요.`;
    } else if (gap > 0) {
      s = `${nm(t1)}${josa(t1.strength, "이", "가")} ${f1(t1.score)}점으로 가장 높지만, 다음 강점인 ${escapeHtml(t2.ko)}(${f1(t2.score)}점)${josa(t2.ko, "과", "와")} ${f1(gap)}점 차이예요. ${f1(gap)}점은 ${typeof CCT_QUESTIONS_SHORT !== "undefined" ? "세" : "다섯"} 문항 가운데 한 문항에서 1점 정도의 차이라, 순위보다 함께 높게 나타났다는 점을 보는 것이 좋아요.`;
    } else {
      const tied = ranked.filter((c) => c.score === t1.score);
      s = `${tied.length > 4 ? `13개 가운데 ${tied.length}개 컬러가` : `${tied.map((c) => `<b>${escapeHtml(c.ko)}</b>`).join("·")}${josa(tied[tied.length - 1].ko, "이", "가")}`} ${f1(t1.score)}점으로 함께 가장 높아요. 이 가운데 ${escapeHtml(t1.ko)}${josa(t1.ko, "을", "를")} 1위로 표시한 것은 점수가 같을 때 쓰는 순서 규칙에 따른 것이에요.`;
    }
    if (near >= 4) s += ` 13개 중 ${near}개 컬러가 ${f1(t1.score - 0.2)}점 이상이라, 하나의 강점이 두드러진다기보다 여러 강점이 고르게 높은 프로필에 가까워요.`;
    if (range <= 0.8) s += ` 가장 높은 점수와 가장 낮은 점수의 차이가 ${f1(range)}점으로, 13개 강점이 비교적 비슷한 수준으로 나타났어요.`;
    return s;
  }

  // 동점 안내 — 계산 과정을 그대로 노출하지 않고 쉬운 말로
  function tiePlainText(scores, ranked) {
    const rk = CCTRank.resolveRanking(scores, cctPicks.rank, { fallback: true });
    const top3 = ranked.slice(0, 3).map((c) => c.key);
    return rk.notes.map((n) => {
      const how = n.steps.some((st) => st.type === "choice") ? "직접 고른 문장" : n.steps.some((st) => st.type === "domain") ? "각 컬러가 속한 강점영역의 평균 비교" : "기본 순서";
      const outside = n.keys.filter((k) => top3.indexOf(k) === -1);
      const names = n.keys.length > 5 ? `${n.keys.length}개` : joinKo(n.keys.map(cmpKo));
      let t = `${names} 컬러가 ${n.score.toFixed(1)}점으로 같아요. TOP 순서는 ${how}로 정했고, 점수는 그대로예요.`;
      if (outside.length) t += outside.length > 5 ? ` TOP3 밖에 놓인 나머지 ${outside.length}개도 같은 점수로 함께 높게 나타난 강점이에요.` : ` TOP3 밖에 놓인 ${joinKo(outside.map(cmpKo))}도 같은 점수로 함께 높게 나타난 강점이에요.`;
      return t;
    });
  }
  function tiePlainHTML(scores, ranked) {
    const notes = tiePlainText(scores, ranked);
    return notes.length ? `<div class="tie-note">${notes.map((t) => `<p>※ ${escapeHtml(t)}</p>`).join("")}</div>` : "";
  }

  // 균형컬러를 정한 방법 — 고객용으로 짧게 (점수 계산 단계·영역 평균 수치는 쓰지 않음)
  function balanceHowText(top1, comp, scores, ranked) {
    const c = comp.chosen, o = comp.other;
    if (!c || !o) return "";
    const cand = (CCT_COMPLEMENT_MAP[top1.key] || []).map(cmpKo);
    let s = `${top1.ko}의 균형 후보는 ${joinKo(cand)}${josa(cand[cand.length - 1], "이에요", "예요")}. CCT는 13개 가운데 가장 낮은 점수를 고르지 않고, ${top1.ko}${josa(top1.ko, "과", "와")} 짝을 이루는 두 후보 가운데 하나를 제안해요.`;
    s += comp.step === 1
      ? ` 두 후보 가운데 지금 상대적으로 덜 꺼내 쓰는 ${c.ko}(${f1(c.score)}점)${josa(c.ko, "을", "를")} 균형 컬러로 제안했어요.`
      : ` 두 후보의 점수가 비슷해(${c.ko} ${f1(c.score)}점 · ${o.ko} ${f1(o.score)}점), 정해진 순서 규칙에 따라 ${c.ko}${josa(c.ko, "을", "를")} 제안했어요. ${o.ko}${josa(o.ko, "도", "도")} 같은 방식으로 함께 쓸 수 있는 자원이에요.`;
    return s;
  }
  // 균형 컬러가 이미 높게 나타난 경우 (TOP3 안이거나 TOP3 최저 점수 이상, 또는 4.0점 이상)
  function balanceIsHigh(ranked, comp) {
    const c = comp.chosen;
    return ranked.slice(0, 3).some((x) => x.key === c.key) || c.score >= ranked[2].score || c.score >= 4.0;
  }
  function balanceHighNote(ranked, comp) {
    const c = comp.chosen;
    return `${c.ko}${josa(c.ko, "은", "는")} 이미 ${f1(c.score)}점으로 높게 나타난 강점이에요. 부족해서 채워야 할 부분이 아니라, 이미 가진 이 힘을 ${ranked[0].ko}의 강점과 의식적으로 이어서 쓰자는 뜻이에요.`;
  }

  // 균형 페이지 ①~④ (요청서 9장 · 10/30 보완) — 화면과 PDF 공통
  function buildBalanceGuideHTML(ranked, comp, scores) {
    const t1 = ranked[0], t2 = ranked[1], cp = comp.chosen;
    const L = balLink(t1.key, cp.key);
    const tieTop = t2 && t2.score === t1.score;
    const close = t2 && Math.round(t1.score * 10) - Math.round(t2.score * 10) <= 2;
    const high = balanceIsHigh(ranked, comp);
    const OS = (k) => (typeof CCT_OVER_SHORT !== "undefined" && CCT_OVER_SHORT[k]) || [];
    // ① 내가 가진 주요 강점 (정의는 앞 쪽에서 이미 설명 — 여기서는 점수와 함께 높은 강점만)
    let p1 = `가장 높게 나타난 강점은 ${escapeHtml(t1.ko)}(${escapeHtml(t1.strength)}, ${f1(t1.score)}점)${josa(t1.strength, "이에요", "예요")}.`;
    if (tieTop) { const tied = ranked.filter((c) => c.score === t1.score); p1 = `${tied.length > 4 ? `13개 가운데 ${tied.length}개 컬러가` : `${tied.map((c) => `${escapeHtml(c.ko)}(${escapeHtml(c.strength)})`).join("·")}${josa(tied[tied.length - 1].strength, "이", "가")}`} ${f1(t1.score)}점으로 함께 가장 높아요. 균형 컬러는 순서 규칙상 1위로 표시된 ${escapeHtml(t1.ko)}${josa(t1.ko, "을", "를")} 기준으로 정했어요.`; }
    else if (close) p1 += ` ${escapeHtml(t2.ko)}(${escapeHtml(t2.strength)}, ${f1(t2.score)}점)도 바로 뒤에서 함께 높게 나타났어요.`;
    // ② 강점이 지나치게 쓰일 때 — 이 균형 자원이 다루는 과사용(짧은 말) + (해당되면) TOP2
    const o1 = (L ? L.over : [0, 1]).map((i) => OS(t1.key)[i]).filter(Boolean).slice(0, 2);
    let p2 = o1.length ? `<p>${escapeHtml(t1.ko)}의 ${escapeHtml(t1.strength)}${josa(t1.strength, "이", "가")} 지나치게 쓰이면 ${o1.map((t, i) => `‘${escapeHtml(t)}’${i < o1.length - 1 ? josa(t, "이나", "나") : ""}`).join(" ")}${o1.length ? euro(o1[o1.length - 1]).replace(/^/, "") : ""} 이어질 수 있어요.</p>` : "";
    const L2 = t2 ? balLink(t2.key, cp.key) : null;
    if (L2 && (close || tieTop) && L2.over && OS(t2.key)[L2.over[0]]) {
      p2 += `<p>${escapeHtml(cp.ko)}${josa(cp.ko, "은", "는")} 함께 높은 ${escapeHtml(t2.ko)}의 균형 후보이기도 해서, ${escapeHtml(t2.ko)}의 ‘${escapeHtml(OS(t2.key)[L2.over[0]])}’도 함께 살펴볼 수 있어요.</p>`;
    }
    p2 += `<p class="cg-sub">지금 그렇다는 뜻이 아니라, 이 강점을 자주 쓸 때 함께 살펴볼 만한 모습이에요. 세 강점의 과사용 신호 전체는 '실전 지침'의 체크리스트에 있어요.</p>`;
    // ③ 왜 이 균형컬러인가 — 선정 기준(짧게) + 두 자원의 관계
    const p3 = `<p>${escapeHtml(balanceHowText(t1, comp, scores, ranked))}</p>${high ? `<p>${escapeHtml(balanceHighNote(ranked, comp))}</p>` : ""}${L ? `<p>${escapeHtml(L.link)}</p>` : `<p>${escapeHtml(cp.ko)}${josa(cp.ko, "은", "는")} ${escapeHtml(cp.core)}이에요.</p>`}`;
    // ④ 함께 쓰는 방법 — 순서 한 문장 + 이 쌍에 맞는 실천(앞에서 쓰지 않은 것)
    const UV = (k) => (typeof CCT_USE_VERB !== "undefined" && CCT_USE_VERB[k]) || ["", ""];
    const how = UV(t1.key)[0] && UV(cp.key)[1]
      ? `<p>함께 쓰는 방법은 간단해요. ${escapeHtml(t1.ko)}${euro(t1.ko)} ${escapeHtml(UV(t1.key)[0])}, 그 과정에서 ${escapeHtml(cp.ko)}${euro(cp.ko)} ${escapeHtml(UV(cp.key)[1])} 거예요.</p>` : "";
    const acts = [];
    if (L) L.use.forEach(([k, i]) => { const t = cctColorByKey(k).actions[i]; if (t && !usedLines.has(t) && acts.length < 3) acts.push(useLine(t)); });
    takeLines(cp.actions, 3 - acts.length, relIdx(cp.key).a).forEach((t) => acts.push(t));
    const p4 = `${how}<ul class="cg-list">${acts.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul><p class="cg-sub">균형의 핵심은 ${escapeHtml(t1.ko)}의 강점을 줄이는 것이 아니라, 그 강점을 유지하면서 ${escapeHtml(cp.ko)}의 자원으로 쓰는 방법을 넓히는 거예요.</p>`;
    const row = (no, t, body) => `<div class="cg-row"><div class="cg-no">${no}</div><div class="cg-body"><div class="cg-t">${t}</div>${body}</div></div>`;
    return `
      <div class="comp-guide">
        ${row("①", "내가 가진 주요 강점", `<p>${p1}</p>`)}
        ${row("②", "강점이 지나치게 쓰일 때", p2)}
        ${row("③", `왜 ${escapeHtml(cp.ko)}인가요?`, p3)}
        ${row("④", "두 자원을 함께 쓰는 방법", p4)}
      </div>`;
  }
  function euro(w) { const s = String(w); const ch = s.charCodeAt(s.length - 1) - 0xac00; if (ch < 0 || ch > 11171) return "로"; const jong = ch % 28; return jong === 0 || jong === 8 ? "로" : "으로"; }

  // TOP3 조합 분석 — 순위 자리에 동사를 붙이지 않고, 실제 정의·특징 태그로만 (요청서 10장)
  function buildComboAnalysisHTML(ranked) {
    const top3 = ranked.slice(0, 3);
    const parts = [];
    const domainOf = (k) => CCT_DOMAINS.find((d) => d.colors.includes(k));
    // 같은 강점영역
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      const a = top3[i], b = top3[j], d = domainOf(a.key);
      if (d && d === domainOf(b.key)) parts.push(`<p>${escapeHtml(a.ko)}(${escapeHtml(a.strength)})${josa(a.strength, "과", "와")} ${escapeHtml(b.ko)}(${escapeHtml(b.strength)})${josa(b.strength, "은", "는")} 모두 '${escapeHtml(d.name)}' 영역에 속해요. ${escapeHtml(d.desc)}과 관련된 두 강점이 함께 높게 나타났어요.</p>`);
    }
    // 공통 특징 태그 (healthy)
    const H = typeof CCT_HTAGS !== "undefined" ? CCT_HTAGS : {};
    const tagMap = {};
    top3.forEach((c) => (H[c.key] || []).forEach((tags, i) => tags.forEach((t) => { (tagMap[t] = tagMap[t] || {}); if (!(c.key in tagMap[t])) tagMap[t][c.key] = i; })));
    const best = Object.entries(tagMap).filter(([, m]) => Object.keys(m).length >= 2).sort((x, y) => Object.keys(y[1]).length - Object.keys(x[1]).length)[0];
    if (best && typeof CCT_TAG_LABEL !== "undefined" && CCT_TAG_LABEL[best[0]]) {
      const [label, scene] = CCT_TAG_LABEL[best[0]];
      const items = top3.filter((c) => c.key in best[1]).map((c) => [c, c.healthy[best[1][c.key]]]).filter(([, t]) => !usedLines.has(t));
      if (items.length >= 2) {
        items.forEach(([, t]) => useLine(t));
        parts.push(`<p>${joinKo(items.map(([c]) => escapeHtml(c.ko)))}의 설명에는 공통적으로 ${escapeHtml(jq(`'${label}'`, "이", "가"))} 들어 있어요.</p><ul class="combo-items">${items.map(([c, t]) => `<li><b>${escapeHtml(c.ko)}</b> ${escapeHtml(t)}</li>`).join("")}</ul><p>그래서 ${escapeHtml(scene)}에서 이 조합이 잘 쓰일 수 있어요.</p>`);
      }
    }
    // 함께 높을 때 살펴볼 점 (overuse 공통 태그 — 가능성으로만)
    const O = typeof CCT_OTAGS !== "undefined" ? CCT_OTAGS : {};
    const om = {};
    top3.forEach((c) => (O[c.key] || []).forEach((t, i) => { (om[t] = om[t] || {}); if (!(c.key in om[t])) om[t][c.key] = i; }));
    const ob = Object.entries(om).find(([, m]) => Object.keys(m).length >= 2);
    if (ob) {
      const OS = (k, i) => ((typeof CCT_OVER_SHORT !== "undefined" && CCT_OVER_SHORT[k]) || [])[i] || "";
      const items = top3.filter((c) => c.key in ob[1]).map((c) => [c, OS(c.key, ob[1][c.key])]);
      parts.push(`<div class="combo-watch"><b>함께 높을 때 살펴볼 점</b> ${items.map(([c, t]) => `${escapeHtml(c.ko)}의 ‘${escapeHtml(t)}’`).join(", ")}${josa(items[items.length - 1][1], "은", "는")} 결이 비슷해서, 두 강점이 함께 강하게 쓰이면 서로를 키울 수 있어요. 지금 그렇다는 뜻이 아니라, 강점을 오래 쓸 때 살펴볼 만한 지점이에요.</div>`);
    }
    if (!parts.length) parts.push(`<p>세 강점은 서로 다른 영역에서 나왔어요. 상황에 따라 먼저 쓰이는 강점이 달라질 수 있으니, 아래 표에서 각 강점이 나타나는 모습을 따로 살펴보세요.</p>`);
    return `<div class="combo-analysis">${parts.join("")}</div>`;
  }




  // 관계 페이지 (요청서 13장 A안 · 10/30 보완) — TOP3 각각 + 세 강점이 함께 작용할 때. 사람을 '잘 맞음/불편함'으로 나누지 않는다
  function buildRelationStrengthHTML(ranked, comp) {
    const top3 = ranked.slice(0, 3), cp = comp.chosen;
    const RT = (k) => (typeof CCT_REL_TEXT !== "undefined" && CCT_REL_TEXT[k]) || "";
    const RR = (k) => (typeof CCT_REL_ROLE !== "undefined" && CCT_REL_ROLE[k]) || ["", ""];
    const OS = (k) => (typeof CCT_OVER_SHORT !== "undefined" && CCT_OVER_SHORT[k]) || [];
    const dot = (c) => `<b style="color:${c.hex}">${escapeHtml(c.ko)}</b>`;
    // ① TOP3 각각
    const each = top3.map((c) => `<li>${dot(c)} <span class="rel-tag">${escapeHtml(c.strength)}</span> ${escapeHtml(RT(c.key))}</li>`).join("");
    // ② 세 강점이 함께 작용할 때
    const r = top3.map((c) => RR(c.key));
    let together = r.every((x) => x[0])
      ? `관계에서는 ${escapeHtml(top3[0].ko)}${euro(top3[0].ko)} ${escapeHtml(r[0][0])}, ${escapeHtml(top3[1].ko)}${euro(top3[1].ko)} ${escapeHtml(r[1][0])}, ${escapeHtml(top3[2].ko)}${euro(top3[2].ko)} ${escapeHtml(r[2][1])} 모습이 함께 나타날 수 있어요.`
      : "";
    const inAx = (ax, side) => top3.filter((c) => CCT_AXES[ax][side].colors.includes(c.key));
    const obj = inAx("empathyObjective", "right"), emp = inAx("empathyObjective", "left");
    const lead = inAx("leadCollab", "right"), col = inAx("leadCollab", "left");
    const nm = (L) => L.map((c) => escapeHtml(c.ko)).join("·");
    let watch = "";
    if (obj.length >= 2 && !emp.length) watch = `${nm(obj)}${josa(obj[obj.length - 1].ko, "이", "가")} 모두 정보와 기준으로 판단하는 쪽이라, 상대의 감정을 먼저 알아주는 표현은 상대적으로 덜 드러날 수 있어요. 판단을 말하기 전에 "지금 마음은 어때?"를 한 번 물어보면 균형이 맞춰져요.`;
    else if (emp.length >= 2 && !obj.length) watch = `${nm(emp)}${josa(emp[emp.length - 1].ko, "이", "가")} 모두 감정과 관계를 먼저 살피는 쪽이라, 분명한 기준이나 내 의견을 말해야 할 때 망설여질 수 있어요. 마음을 알아준 뒤에 내 생각도 한 문장으로 덧붙여 보세요.`;
    else if (lead.length >= 2 && !col.length) watch = `${nm(lead)}${josa(lead[lead.length - 1].ko, "이", "가")} 모두 먼저 이끄는 쪽이라, 상대가 따라올 시간을 충분히 주지 못할 때가 있을 수 있어요. 결정 전에 상대의 속도와 생각을 한 번 확인해 보세요.`;
    else if (col.length >= 2 && !lead.length) watch = `${nm(col)}${josa(col[col.length - 1].ko, "이", "가")} 모두 맞추고 조율하는 쪽이라, 내 의견을 분명히 말해야 할 때 뒤로 물러설 수 있어요. 함께 정하는 자리에서 내 생각을 먼저 한 문장으로 말해 보세요.`;
    else if (obj.length && emp.length) watch = `${nm(obj)}의 기준과 ${nm(emp)}의 공감이 함께 있어, 관계에서 원칙과 마음을 함께 챙길 수 있는 조합이에요. 두 쪽이 부딪힐 때는 마음을 먼저 듣고 기준을 나중에 말하는 순서가 도움이 될 수 있어요.`;
    // ③ 지나치게 쓸 때 살펴볼 소통 습관 — TOP3 각각 하나씩 (관계 장면에 해당하는 과사용)
    const habits = top3.map((c) => {
      const idx = ((typeof CCT_REL_OVER !== "undefined" && CCT_REL_OVER[c.key]) || [])[0];
      const t = OS(c.key)[idx != null ? idx : 0];
      return t ? `<li>${dot(c)} ${escapeHtml(t)}</li>` : "";
    }).join("");
    const balActs = [];
    relIdx(cp.key).a.forEach((i) => { const t = cp.actions[i]; if (t && !usedLines.has(t) && balActs.length < 2) balActs.push(useLine(t)); });
    if (!balActs.length) takeLines(cp.actions, 1).forEach((t) => balActs.push(t));
    // ④⑤ (11/05) TOP3 세 강점 모두
    const others = top3.map((c) => { const t = (typeof CCT_REL_OTHER !== "undefined" && CCT_REL_OTHER[c.key]) || ""; return t ? `<li>${dot(c)} ${escapeHtml(t)}</li>` : ""; }).join("");
    const relBal = top3.map((c) => { const t = (typeof CCT_REL_BAL !== "undefined" && CCT_REL_BAL[c.key]) || ""; return t ? `<li>${dot(c)} ${escapeHtml(t)}</li>` : ""; }).join("");
    let secNo = 0;
    const sec = (t, body) => `<div class="rel-sec"><div class="rel-h"><span>${++secNo}</span>${t}</div>${body}</div>`;
    return `
      <div class="rel-wrap">
        ${sec("세 강점이 관계에서 발휘되는 모습", `<ul class="rel-list">${each}</ul>`)}
        ${together || watch ? sec("세 강점이 함께 작용할 때", `${together ? `<p class="rel-p">${together}</p>` : ""}${watch ? `<p class="rel-note">${watch}</p>` : ""}`) : ""}
        ${habits ? sec("강점을 지나치게 쓸 때 살펴볼 소통 습관", `<ul class="rel-list">${habits}</ul><p class="rel-note">상대가 겪는 문제를 말하는 것이 아니라, 대화할 때 내가 한 번 살펴볼 만한 습관이에요.</p>`) : ""}
        ${sec("나와 다른 강점을 가진 사람을 이해하는 관점", `<p class="rel-note">CCT는 사람을 '잘 맞는 사람'과 '불편한 사람'으로 나누지 않아요. 같은 상황에서도 사람마다 먼저 쓰는 강점이 다를 뿐이에요.</p><ul class="rel-list">${others}</ul>`)}
        ${sec("관계에서 균형 있게 써 보기", `<ul class="rel-list">${relBal}</ul>${balActs.length ? `<p class="rel-note">균형 컬러 ${escapeHtml(cp.ko)}의 힘을 빌린다면: ${escapeHtml(balActs[0])}</p>` : ""}`)}
      </div>`;
  }

  // 6대 강점영역 전체 읽기 (10/30) — 점수 나열이 아니라 프로필의 큰 특징을 한 문단으로
  function buildDomainReadHTML(domainScores, ranked) {
    const D = domainScores.slice().sort((a, b) => b.value - a.value);
    const PH = (d) => (typeof CCT_DOMAIN_PHRASE !== "undefined" && CCT_DOMAIN_PHRASE[d.key]) || "";
    const q10 = (v) => Math.round(v * 10);
    const tops = D.filter((d) => q10(d.value) === q10(D[0].value)), lows = D.filter((d) => q10(d.value) === q10(D[D.length - 1].value));
    const range = Math.round((D[0].value - D[D.length - 1].value) * 10) / 10;
    const nm = (L) => L.map((d) => `‘${escapeHtml(d.name)}’`).join("·");
    let s;
    if (range <= 0.4) {
      s = `여섯 영역의 점수가 ${f1(D[D.length - 1].value)}~${f1(D[0].value)}점 사이로 차이가 작아요. 한 방향에 치우치기보다 여러 방식의 강점을 고르게 쓰는 프로필에 가까워요.`;
    } else {
      s = `여섯 영역 가운데 ${nm(tops)}${josa(tops[tops.length - 1].name, "이", "가")} ${f1(tops[0].value)}점으로 가장 높고, ${nm(lows)}${josa(lows[lows.length - 1].name, "이", "가")} ${f1(lows[0].value)}점으로 가장 낮아요(차이 ${f1(range)}점). ` +
        `${escapeHtml(PH(tops[0]))} 쪽의 강점이 ${escapeHtml(PH(lows[0]))} 쪽보다 먼저, 더 자주 쓰이는 프로필이라고 볼 수 있어요.`;
    }
    const tdom = ranked.slice(0, 3).map((c) => domainScores.find((d) => d.colors.includes(c.key))).filter(Boolean);
    const uniq = [...new Set(tdom.map((d) => d.name))];
    s += uniq.length === 3
      ? ` TOP3 강점은 세 영역에 하나씩 흩어져 있어, 상황에 따라 서로 다른 방식의 강점을 꺼내 쓸 수 있어요.`
      : ` TOP3 강점 가운데 ${uniq.length === 1 ? "세 개가 모두" : "두 개가"} ‘${escapeHtml(tdom.find((d, i) => tdom.findIndex((x) => x.name === d.name) !== i)?.name || uniq[0])}’ 영역에 모여 있어, 이 영역의 힘이 특히 두드러지게 쓰일 수 있어요.`;
    s += ` 가장 낮은 영역도 부족하다는 뜻이 아니라, 지금은 상대적으로 덜 꺼내 쓰는 방식이라는 뜻이에요.`;
    return `<div class="domain-read"><div class="dl-heading">한눈에 보는 6대 강점영역</div><p>${s}</p></div>`;
  }

  function computeDomainScores(scores) {
    return CCT_DOMAINS.map((d) => {
      const vals = d.colors.map((k) => scores[k]);
      return { ...d, value: vals.reduce((a, b) => a + b, 0) / vals.length };
    }).sort((a, b) => b.value - a.value);
  }

  // Replaces the raw 13-color bar list that used to sit at the bottom of the
  // profile/overview page — that page is meant to be a skimmable "profile",
  // and a wall of 13 bars didn't read that way. This condenses the same
  // profile down to what actually matters at a glance (TOP3 + complement,
  // the single highest domain, and the two axis leanings); the full
  // color-by-color bar list still exists, just moved to a dedicated section
  // at the very end of the report (see buildReportBlocks) instead of living
  // here.
  // The four TOP1-3 + complement stat cards. Shared by the PDF's profile page
  // and the on-screen result, so both always show the same four colors.
  function buildQuickCardsHTML(ranked, comp) {
    // Labels say "강점" / "보완 컬러" outright — plain "TOP1/TOP2/TOP3" left
    // readers thinking these were just "my colors" rather than strength colors.
    // A color can be BOTH a TOP3 strength and the complement (~2.5% of results;
    // in 72% of those the alternate candidate is also a top strength, so
    // swapping colors doesn't fix it). Rendering it twice looked like a bug, so
    // the two labels are merged onto one card instead of duplicating it.
    const topKeys = ranked.slice(0, 3).map((c) => c.key);
    const compIsTop = topKeys.indexOf(comp.chosen.key);
    const cards = ranked.slice(0, 3).map((c, i) => ({
      rank: i === compIsTop ? `강점 TOP${i + 1} · 균형` : `강점 TOP${i + 1}`,
      dual: i === compIsTop,
      c,
    }));
    if (compIsTop === -1) cards.push({ rank: "균형 컬러", dual: false, c: comp.chosen });
    return cards
      .map(
        ({ rank, c, dual }) => `
        <div class="quick-card${dual ? " qc-dual" : ""}">
          <div class="qc-rank">${rank}</div>
          <div class="qc-dot" style="background:${c.hex}"></div>
          <div class="qc-name">${escapeHtml(c.ko)}</div>
          <div class="qc-strength">${escapeHtml(c.strength)}</div>
          <div class="qc-score">${c.score.toFixed(1)} / 5.0</div>
        </div>
      `
      )
      .join("");
  }

  // One-paragraph recap that narrates EXACTLY the four cards shown directly
  // above it (TOP1, TOP2, TOP3, complement) and nothing else. It used to talk
  // about the 6대 강점영역 average and the two reference axes instead — numbers
  // that appear nowhere in those cards — which made the paragraph read as if it
  // belonged to a different section. Keep this paragraph tied to the cards:
  // if it mentions a figure, that figure should be visible right above it.
  function buildQuickFactsHTML(ranked, comp, tailText, scores) {
    const t2 = ranked[1], t3 = ranked[2], cp = comp.chosen;
    const nm = (c) => `<b>${escapeHtml(c.ko)} · ${escapeHtml(c.strength)}</b>`;
    const others = ranked[0].score === t2.score ? `` : `${nm(t2)}, ${nm(t3)}도 함께 높게 나타났어요. `;
    return `
      <div class="quick-facts">
        ${distParagraph(ranked)}
        ${others}균형 컬러로는 ${nm(cp)}${josa(cp.strength, "을", "를")} 제안해요. 대표 강점을 더 유연하게 쓰도록 함께 살펴볼 자원이에요.
        ${tailText}
      </div>
      ${scores ? tiePlainHTML(scores, ranked) : ""}
    `;
  }


  function buildProfileQuickSummaryHTML(ranked, comp, scores) {
    return `
      <div class="quick-summary">
        <div class="section-subtitle">한눈에 보는 요약</div>
        <div class="quick-grid">${buildQuickCardsHTML(ranked, comp)}</div>
        ${buildQuickFactsHTML(ranked, comp, '13개 컬러 전체 점수는 리포트 맨 뒤 "컬러별 상세 점수"에서 확인하실 수 있어요.', scores)}
      </div>
    `;
  }


  // One 13-color score bar. Single source of truth for the row markup: the PDF
  // appendix maps it into an array (so it can chunk 5-per-block across pages),
  // the on-screen panel just joins them all together.
  function buildScoreBarRowHTML(c, i) {
    const pct = Math.max(4, ((c.score - 1) / 4) * 100);
    return `
      <div class="bar-row ${i < 3 ? "is-top" : ""}">
        <div class="label-line">
          <div class="name"><span class="swatch" style="background:${c.hex}"></span>${escapeHtml(c.ko)} · ${escapeHtml(c.strength)}</div>
          <div class="score">${c.score.toFixed(1)} / 5.0</div>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${c.hex}"></div></div>
      </div>
    `;
  }

  // v3test_02: 옛 「관계에서 만나는 컬러」(잘 맞는/불편한 사람 판정)는 삭제 → buildRelationStrengthHTML


  // Side-by-side "at a glance" comparison of the reader's single strongest
  // color against their complement. Straight from the guide data — score, core
  // definition, domain group, a healthy expression and an overuse warning —
  // so the two profiles can be read against each other in one pass instead of
  // being scattered across two separate sections.
  function buildColorCompareTableHTML(top1, comp) {
    const rows = [
      ["점수", `${top1.score.toFixed(1)} / 5.0`, `${comp.score.toFixed(1)} / 5.0`],
      ["핵심 정의", top1.core, comp.core],
      ["속한 강점영역", top1.group, comp.group],
    ];
    const head = (c, role) => `
      <div class="cmp-col-head">
        <div class="cmp-role">${escapeHtml(role)}</div>
        <div class="cmp-name"><span class="cmp-dot" style="background:${c.hex}"></span>${escapeHtml(c.ko)} · ${escapeHtml(c.strength)}</div>
      </div>`;
    const body = rows.map(([label, a, b]) => `
        <div class="cmp-row">
          <div class="cmp-label">${escapeHtml(label)}</div>
          <div class="cmp-val cmp-val-a">${escapeHtml(a)}</div>
          <div class="cmp-val cmp-val-b">${escapeHtml(b)}</div>
        </div>`).join("");
    return `
      <div class="cmp-table">
        <div class="cmp-row cmp-header">
          <div class="cmp-label"></div>
          <div class="cmp-val">${head(top1, "강점 컬러")}</div>
          <div class="cmp-val">${head(comp, "균형 컬러")}</div>
        </div>
        ${body}
      </div>
    `;
  }


  // ---------- 강점 컬러 × 보완 컬러의 균형 ----------
  // Pairs the reader's single strongest color with their complement and spells
  // out what the two produce together. Every sentence is assembled from fields
  // that already exist for those two colors in the guide data (core / healthy /
  // overuse / actions / growthQuestion) — this section introduces no new
  // psychological claim of its own, it just puts the existing two profiles
  // side by side and names the trade they make.
  function buildStrengthBalanceHTML(top1, comp) {
    const L = balLink(top1.key, comp.key);
    const scenes = L ? L.scenes : [];
    const body = scenes.length
      ? `<div class="syn-scenes">${scenes.map(([w, t]) => `<div class="syn-scene"><div class="syn-when">${escapeHtml(w)}</div><div class="syn-what">${escapeHtml(t)}</div></div>`).join("")}</div>`
      : `<p class="syn-text">두 강점을 함께 쓰는 장면은 '균형 컬러' 쪽의 활용 방법을 참고해 주세요.</p>`;
    return `
      <div class="syn-wrap">
        <div class="syn-row">
          <div class="syn-label">이럴 때 두 자원을 함께 써 보세요</div>
          ${body}
        </div>
      </div>
    `;
  }


  // Radar/spider chart of all 13 colors (SVG shapes only — labels are absolutely
  // positioned HTML so html2canvas renders the Korean text reliably).
  function buildRadarChartHTML(scores) {
    const n = CCT_COLORS.length;
    const maxR = 100;
    const labelR = maxR + 22;
    const textPad = 56;
    const half = labelR + textPad;
    const W = half * 2, H = half * 2;
    const cx = half, cy = half;
    const angleStep = (2 * Math.PI) / n;
    const levels = 4;

    function pt(i, frac) {
      const angle = -Math.PI / 2 + i * angleStep;
      const r = frac * maxR;
      return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
    }

    let gridPolys = "";
    for (let l = 1; l <= levels; l++) {
      const frac = l / levels;
      const pts = CCT_COLORS.map((c, i) => pt(i, frac).join(",")).join(" ");
      gridPolys += `<polygon points="${pts}" fill="none" stroke="#e7e5ec" stroke-width="1"/>`;
    }
    let axisLines = "";
    CCT_COLORS.forEach((c, i) => {
      const [x, y] = pt(i, 1);
      axisLines += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#e7e5ec" stroke-width="1"/>`;
    });

    const dataPts = CCT_COLORS.map((c, i) => {
      const frac = Math.max(0.04, Math.min(1, (scores[c.key] - 1) / 4));
      return pt(i, frac);
    });
    const dataPolygon = dataPts.map((p) => p.join(",")).join(" ");
    const dots = CCT_COLORS.map((c, i) => {
      const [x, y] = dataPts[i];
      return `<circle cx="${x}" cy="${y}" r="3.4" fill="${c.hex}" stroke="#fff" stroke-width="1.2"/>`;
    }).join("");

    const labels = CCT_COLORS.map((c, i) => {
      const [x, y] = pt(i, labelR / maxR);
      const dx = x - cx;
      let justify = "center", translateX = "-50%";
      if (dx < -6) { justify = "flex-end"; translateX = "-100%"; }
      else if (dx > 6) { justify = "flex-start"; translateX = "0%"; }
      return `<div class="radar-label" style="left:${x}px;top:${y}px;transform:translate(${translateX},-50%);justify-content:${justify}">
        <span class="radar-label-name">${escapeHtml(c.ko)}</span><span class="radar-label-score">${scores[c.key].toFixed(1)}</span>
      </div>`;
    }).join("");

    return `
      <div class="radar-wrap" style="width:${W}px;height:${H}px;">
        <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
          ${gridPolys}
          ${axisLines}
          <polygon points="${dataPolygon}" fill="rgba(77,90,158,0.16)" stroke="#4D5A9E" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
          ${dots}
        </svg>
        ${labels}
      </div>
    `;
  }

  // Strength / complement summary card (mirrors the "강점지능·약점지능" style
  // reference the user shared — but per the CCT guide's ipsative framing we
  // always call the lower end "보완 컬러" (growth resource), never "약점"/weakness).
  //
  // IMPORTANT: "보완 컬러" here is the SAME color as the deep-dive section below
  // (comp.chosen, from getComplement()/CCT_COMPLEMENT_MAP) — a pre-designed
  // theoretical counterpart to the TOP1 strength (CCT 해석 가이드 5장 표), NOT
  // simply whichever of the 13 colors scored lowest. Keeping this card and the
  // deep-dive section pointing at the same color avoids the report naming two
  // different colors "보완 컬러" in two places.
  function buildProfileSummaryHTML(ranked, top1, comp) {
    const top = ranked.slice(0, 3);
    const topNames = top.map((c) => `${c.ko} · ${c.strength}`).join(", ");
    const doms = [...new Set(top.map((c) => (CCT_DOMAINS.find((d) => d.colors.includes(c.key)) || {}).name).filter(Boolean))];
    const topText = `13개 컬러 가운데 ${top.map((c) => `${c.ko}(${f1(c.score)})`).join("·")}${josa(top[top.length - 1].ko, "이", "가")} TOP3로 나타났어요. ` +
      (doms.length === 3 ? `세 강점이 서로 다른 세 영역(${doms.join("·")})에 걸쳐 있어요.` : (() => {
        const dn = (c) => (CCT_DOMAINS.find((d) => d.colors.includes(c.key)) || {}).name;
        const same = top.filter((c) => top.filter((x) => dn(x) === dn(c)).length > 1);
        return `${same.map((c) => c.ko).join("·")}${josa(same[same.length - 1].ko, "이", "가")} 같은 ‘${dn(same[0])}’ 영역에 속해 있어요.`;
      })()) +
      ` 세 강점이 어떻게 함께 쓰이는지는 다음 쪽에서 살펴봐요.`;
    const cp = comp.chosen;
    const compText = `${top1.ko}(${top1.strength})의 강점을 더 유연하게 쓰도록 함께 살펴볼 자원이에요. 왜 ${jq(cp.ko, "이", "가")} 제안되었는지, 어떻게 써 볼 수 있는지는 '균형 컬러' 쪽에서 설명해요.`;
    return `
      <div class="rp-summary-card">
        <div class="rp-summary-row is-strength">
          <div class="rp-summary-label">강점 컬러</div>
          <div class="rp-summary-body">
            <h4>${escapeHtml(topNames)}</h4>
            <p>${escapeHtml(topText)}</p>
          </div>
        </div>
        <div class="rp-summary-row is-growth">
          <div class="rp-summary-label">균형 컬러</div>
          <div class="rp-summary-body">
            <h4>${escapeHtml(`${cp.ko} · ${cp.strength}`)}</h4>
            <p>${escapeHtml(compText)}</p>
          </div>
        </div>
      </div>
    `;
  }


  // Explains WHY this specific color was chosen as the complement — the
  // psychological rationale behind the pre-designed pairing, not a "your
  // lowest score" statement. Built from each color's own `core` description so
  // every TOP1×complement combination gets its own coherent contrast, rather
  // than one generic boilerplate sentence.



  // ---------- TOP3 comparison + growth-focused complement + action guide ----------
  // Enneagram-style comparative structure: instead of narrating all 13 colors in
  // full, we compare the top 3 strength colors side by side, give the single
  // complement color its own deep-dive growth section, then close with concrete,
  // actionable guidance. (Full 13-color scores still appear as compact charts —
  // bar chart / domain grid / axis cards — further down, just not as 13 separate
  // narrative cards.)
  function buildComboTypeName(ranked) {
    return ranked.slice(0, 3).map((c) => c.ko).join(" · ") + " 조합";
  }




  function buildTop3CompareHTML(ranked) {
    const top3 = ranked.slice(0, 3);
    const combo = buildComboAnalysisHTML(ranked);
    const rows = top3.map((c, i) => {
      const items = takeLines(c.healthy, 2, relIdx(c.key).h).map((h) => `<li>${escapeHtml(h)}</li>`).join("");
      return `
          <tr>
            <td class="ct-color"><span class="ct-swatch" style="background:${c.hex}"></span>TOP${i + 1} · ${escapeHtml(c.ko)}<br/><small>${f1(c.score)}</small></td>
            <td class="ct-strength">${escapeHtml(c.strength)}<br/><small>${escapeHtml(c.core)}</small></td>
            <td><ul>${items}</ul></td>
          </tr>`;
    }).join("");
    const adj = ranked.slice(3, 5);
    let adjacentNote = "";
    if (adj.length) {
      const same = adj.filter((c) => c.score === top3[2].score);
      adjacentNote = same.length
        ? `<div class="ct-adjacent">4~5위 ${adj.map((c) => `${escapeHtml(c.ko)}(${f1(c.score)}점)`).join(", ")} 가운데 ${joinKo(same.map((c) => escapeHtml(c.ko)))}${josa(same[same.length - 1].ko, "은", "는")} TOP3와 같은 점수예요. 순서 규칙으로 TOP3 밖에 놓였을 뿐, 함께 높은 강점으로 보셔도 돼요.</div>`
        : `<div class="ct-adjacent">4~5위는 ${adj.map((c) => `${escapeHtml(c.ko)}(${f1(c.score)}점)`).join(", ")}이에요. TOP3와 점수 차이가 크지 않다면 상황에 따라 함께 나타날 수 있는 강점이니 참고해 보세요.</div>`;
    }
    return `
      <div class="ct-headline">${escapeHtml(buildComboTypeName(ranked))}</div>
      ${combo}
      <table class="compare-table">
        <thead><tr><th>컬러</th><th>핵심 강점</th><th>이런 모습으로 나타날 수 있어요</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${adjacentNote}`;
  }

  function buildActionGuideHTML(ranked, comp, scores) {
    const top3 = ranked.slice(0, 3);
    // 과사용을 다루는 처방 문장(remedy)은 경고 카드에서 같은 컬러의 조절 방법으로 쓰고, 활용법에서는 뺀다
    const topActionsHtml = top3.map((c, i) => {
      const items = takeLines(c.actions, 3, remedyIdx(c.key).concat(relIdx(c.key).a)).map((a) => `<li>${escapeHtml(a)}</li>`).join("");
      return `
          <div class="ag-item">
            <div class="ag-item-label" style="color:${c.hex}">TOP${i + 1} · ${escapeHtml(c.ko)} · ${escapeHtml(c.strength)}</div>
            <ul>${items}</ul>
          </div>`;
    }).join("");
    // 과사용 경고 신호 체크리스트 (10/30) — TOP3 모두, 과사용 문항 3개 전체 + 균형 있게 쓰는 방법 (빈 카드가 생기지 않게)
    const warnCards = top3.map((c, i) => {
      const items = c.overuse.map((o) => `<li>${escapeHtml(o)}</li>`).join("");
      const rem = ((typeof CCT_REMEDY !== "undefined" && CCT_REMEDY[c.key]) || []).filter((x) => x != null);
      const ri = rem.find((x) => !usedLines.has(c.actions[x]));
      const tip = ri != null ? useLine(c.actions[ri]) : ((typeof CCT_BAL_TIP !== "undefined" && CCT_BAL_TIP[c.key]) || "");
      return `
          <div class="ag-warn-card">
            <div class="ag-warn-head">
              <span class="ag-warn-tag" style="background:${c.hex};color:${getContrastText(c.hex)}">TOP${i + 1} · ${escapeHtml(c.ko)}</span>
              <span class="ag-warn-strength">${escapeHtml(c.strength)} · ${f1(c.score)}점</span>
            </div>
            <ul class="ag-warn-list">${items}</ul>
            ${tip ? `<div class="ag-warn-balance"><b>균형 있게 쓰려면</b> ${escapeHtml(tip)}</div>` : ""}
          </div>`;
    }).join("");
    const checkItems = top3.map((c) => `
        <div class="ag-check">
          <div class="ag-check-tag" style="background:${c.hex};color:${getContrastText(c.hex)}">${escapeHtml(c.ko)}</div>
          <div class="ag-check-q">${escapeHtml(c.growthQuestion)}</div>
        </div>`).join("");
    // 이번 주 실천 미션 — 앞에서 쓰지 않은 문장으로 세 가지 (모자라면 '균형 있게 쓰는 방법' 문장으로 채움)
    const mission = [];
    [comp.chosen, top3[0], top3[1], top3[2]].forEach((c) => { if (mission.length < 3) takeLines(c.actions, 1, relIdx(c.key).a).forEach((t) => mission.push(t)); });
    top3.forEach((c) => { const t = typeof CCT_BAL_TIP !== "undefined" ? CCT_BAL_TIP[c.key] : ""; if (mission.length < 3 && t && !usedLines.has(t)) mission.push(useLine(t)); });
    mission.push("이번 주에 해 본 것 가운데 가장 도움이 된 한 가지를 짧게 기록해 보세요.");
    const missionItems = mission.map((m) => `<li>${escapeHtml(m)}</li>`).join("");
    return buildActionGuideBlocks(topActionsHtml, warnCards, checkItems, missionItems).join("");
  }


  // Same content as buildActionGuideHTML, handed back as two page-sized pieces.
  // One combined block measured 275mm against a 261mm usable page, so its tail
  // (이번 주 실천 미션) was being clipped off the sheet.
  function buildActionGuidePartsHTML(ranked, comp, scores) {
    const html = buildActionGuideHTML(ranked, comp, scores);
    const marker = '<div class="ag-block">';
    const pieces = html.split(marker).filter((x) => x.trim()).map((x) => marker + x);
    if (pieces.length < 4) return [html, ""];
    return [pieces.slice(0, 2).join(""), pieces.slice(2).join("")];
  }

  function buildActionGuideBlocks(topActionsHtml, warnCards, checkItems, missionItems) {
    return [`
      <div class="ag-block">
        <div class="section-subtitle">TOP 3 강점 활용법</div>
        <p class="section-desc">각 강점이 실제로 힘을 발휘하는 구체적인 장면이에요.</p>
        <div class="ag-grid">${topActionsHtml}</div>
      </div>
      <div class="ag-block">
        <div class="section-subtitle">과사용 경고 신호 체크리스트</div>
        <p class="section-desc">강점도 지나치게 쓰이면 부담으로 작동할 수 있어요. 아래 신호가 반복된다면 잠시 속도를 조절해볼 시점이에요.</p>
        <div class="ag-warn-grid">${warnCards}</div>
      </div>
      <div class="ag-block">
        <div class="section-subtitle">스스로 점검하는 질문</div>
        <p class="section-desc">판단이 어려운 순간에 아래 질문을 꺼내보면, 지금 강점을 잘 쓰고 있는지 스스로 가늠할 수 있어요.</p>
        <div class="ag-checks">${checkItems}</div>
      </div>
      <div class="ag-block">
        <div class="section-subtitle">이번 주 실천 미션</div>
        <div class="ag-mission"><ul>${missionItems}</ul></div>
      </div>
    `];
  }

  // Extra, personalized context for the TOP3 comparison page: where the trio
  // collectively leans on the two reference axes (using the SAME CCT_AXES data
  // as the retired "보조 성향축" cards did), plus a few concrete scenarios
  // where the combination tends to shine. Purely descriptive/informational —
  // never prescriptive or diagnostic.
  function buildTop3SynergyHTML(ranked) {
    const top3 = ranked.slice(0, 3);
    const [t1, t2, t3] = top3;

    // Name the colors rather than counting them — "2개 컬러가 협력 쪽" told the
    // reader nothing about WHICH of their strengths pulls that way.
    const swatchName = (c) =>
      `<b style="color:${c.hex}">${escapeHtml(c.ko)}</b>`;
    const axisNotes = [];
    Object.values(CCT_AXES).forEach((axis) => {
      const leftHits = top3.filter((c) => axis.left.colors.includes(c.key));
      const rightHits = top3.filter((c) => axis.right.colors.includes(c.key));
      const write = (hits, side) =>
        `${hits.map(swatchName).join("과 ")}${josa(hits[hits.length - 1].ko, "이", "가")} '${escapeHtml(
          side.name
        )}' 쪽에 속해, ${escapeHtml(axis.label)} 축에서 ${escapeHtml(side.name)} 지향이 뚜렷한 조합이에요.`;
      if (leftHits.length >= 2 && leftHits.length > rightHits.length) {
        axisNotes.push(write(leftHits, axis.left));
      } else if (rightHits.length >= 2 && rightHits.length > leftHits.length) {
        axisNotes.push(write(rightHits, axis.right));
      }
    });


    return `
      ${
        axisNotes.length
          ? `
        <div class="t3-synergy-block">
          <div class="section-subtitle">이 조합의 종합 성향</div>
          <div class="t3-axis-notes">${axisNotes.map((n) => `<p>${n}</p>`).join("")}</div>
        </div>
      `
          : ""
      }
    `;
  }

  // Venn-style infographic pairing the TOP1 strength color with the complement
  // color — a quick visual anchor for "these two work together" before the
  // written rationale. Labels are absolutely-positioned HTML (not SVG <text>)
  // for the same reason as the radar chart: html2canvas renders Korean text
  // through real DOM/CSS far more reliably than through SVG <text> nodes.
  function buildSynergyVennHTML(top1, compColor) {
    const R = 88;
    const D = 96; // distance between circle centers — controls overlap size
    const W = 340,
      H = 200;
    const leftCx = W / 2 - D / 2,
      rightCx = W / 2 + D / 2,
      cy = H / 2;
    const leftInk = getContrastText(top1.hex);
    const rightInk = getContrastText(compColor.hex);

    return `
      <div class="synergy-venn-wrap" style="width:${W}px;height:${H}px;">
        <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
          <circle cx="${leftCx}" cy="${cy}" r="${R}" fill="${top1.hex}" opacity="0.9" stroke="#ffffff" stroke-width="2" stroke-opacity="0.55"/>
          <circle cx="${rightCx}" cy="${cy}" r="${R}" fill="${compColor.hex}" opacity="0.9" stroke="#ffffff" stroke-width="2" stroke-opacity="0.55"/>
        </svg>
        <div class="synergy-label synergy-label-left" style="left:${leftCx - R * 0.42}px;top:${cy}px;color:${leftInk}">
          <div class="synergy-tag">강점 컬러</div>
          <div class="synergy-name">${escapeHtml(top1.ko)}</div>
          <div class="synergy-sub">${escapeHtml(top1.strength)}</div>
        </div>
        <div class="synergy-label synergy-label-right" style="left:${rightCx + R * 0.42}px;top:${cy}px;color:${rightInk}">
          <div class="synergy-tag">균형 컬러</div>
          <div class="synergy-name">${escapeHtml(compColor.ko)}</div>
          <div class="synergy-sub">${escapeHtml(compColor.strength)}</div>
        </div>
        <div class="synergy-mid-wrap" style="left:${(leftCx + rightCx) / 2}px;top:${cy}px;">
          <div class="synergy-mid-ring"></div>
          <div class="synergy-mid-badge"><div class="synergy-mid-text">균형<br/>포인트</div></div>
        </div>
      </div>
    `;
  }

  // Fills the leftover whitespace under the TOP3 comparison + synergy content
  // with a compact, more visual "who am I" breakdown — one line per TOP color
  // framed as an identity statement (not just a strength label), plus a short
  // closing line tying all three together. `core` fields in data.js are all
  // phrased as "...하는 힘" (a noun phrase ending in "힘"), which reads
  // naturally as "...하는 사람" once the trailing "힘" is swapped for "사람".
  // 세 강점이 한 사람 안에서 맡는 역할 (10/30: 정의를 되풀이하지 않고 조합 속 역할로)
  function buildTop3PersonaHTML(ranked) {
    const top3 = ranked.slice(0, 3);
    const R = (k) => (typeof CCT_ROLE !== "undefined" && CCT_ROLE[k]) || ["", ""];
    const items = top3.map((c, i) => {
      const ev = takeLines(c.healthy, 1, relIdx(c.key).h)[0] || "";
      return `
          <div class="persona-item">
            <div class="persona-num" style="background:${c.hex};color:${getContrastText(c.hex)}">${i + 1}</div>
            <div class="persona-body">
              <div class="persona-head"><span class="persona-name" style="color:${c.hex}">${escapeHtml(c.ko)} · ${escapeHtml(c.strength)}</span><span class="persona-role">${escapeHtml(R(c.key)[0])}</span></div>
              <p class="persona-text"><b>${escapeHtml(R(c.key)[1])} 역할</b>을 맡아요. ${escapeHtml(ev)}</p>
            </div>
          </div>`;
    }).join("");
    const order = typeof CCT_ROLE_ORDER !== "undefined" ? CCT_ROLE_ORDER : [];
    const sorted = top3.slice().sort((a, b) => order.indexOf(R(a.key)[0]) - order.indexOf(R(b.key)[0]));
    let together = `세 강점을 한 사람 안에서 보면, ${sorted.map((c, i) => `${escapeHtml(c.ko)}${josa(c.ko, "은", "는")} ${escapeHtml(R(c.key)[1])} 쪽${i < 2 ? "," : "을"}`).join(" ")} 맡는 모습이에요.`;
    const types = top3.map((c) => R(c.key)[0]);
    const dup = types.find((t, i) => types.indexOf(t) !== i);
    if (dup) together += ` 두 강점이 같은 '${dup}' 쪽에 모여 있어, 이 역할에서는 특히 힘이 크게 나타날 수 있어요.`;
    if (!types.includes("연결")) together += ` 사람 사이를 잇는 역할(공감·표현·조율)은 TOP3 밖에 있어, 관계가 중요한 장면에서는 의식적으로 꺼내 쓰면 좋아요.`;
    else if (!types.includes("실행") && !types.includes("조절")) together += ` 일을 끝까지 실행으로 옮기는 역할은 TOP3 밖에 있어, 마무리가 필요한 장면에서는 일정과 담당을 따로 정해 두면 좋아요.`;
    return `
      <div class="t3-persona-block">
        <div class="section-subtitle">세 강점이 함께 맡는 역할</div>
        <p class="persona-together">${together}</p>
        <div class="persona-grid">${items}</div>
      </div>
    `;
  }


  // Builds the report as an ARRAY of independent { html, flexible } blocks (not one
  // giant string). Each block is rendered to its own canvas and placed on the PDF
  // page as a whole, so a card/paragraph is never sliced across a page break.
  //
  // "flexible: true" marks supplementary blocks (score chart chunks, domain grid,
  // axis cards) that generatePdf() is allowed to pull out of order into a leftover
  // page gap so pages don't end with large blank space. "flexible: false" (rigid)
  // blocks — the cover, the overview, each of the 13 color profile cards, the combo
  // read, and the disclaimer — always stay in their original relative order.
  // =====================================================================
  // 청소년 버전(kids) 결과 화면 · 결과지 — 어린이가 혼자 읽을 수 있는 말로
  //   점수·순위·동점·균형 컬러는 어른용과 같은 규칙. 문장은 js/kids-data.js(KIDS)에서.
  // =====================================================================
  const kidCol = (k) => CCT_COLORS.find((c) => c.key === k) || { ko: k, hex: "#999", strength: "" };
  function kidJobTags(j) { return j.c.map((k) => { const c = kidCol(k); return `<span class="kj-tag">${kidDot(c, 10)}<span>${escapeHtml(c.ko)}</span></span>`; }).join(""); }
  function kidJobsWebHTML(ranked) {
    if (typeof pickKidsJobs !== "function") return "";
    const jobs = pickKidsJobs(ranked, 3);
    return `
      <section class="rs-block">
        <h2 class="rs-title">나에게 어울리는 직업 TOP3</h2>
        <div class="kj-list">${jobs.map((j, i) => `
          <div class="kj-item">
            <span class="kj-no" style="background:${kidCol(j.c[0]).hex}">${i + 1}</span>
            <div class="kj-body">
              <div class="kj-head"><b>${escapeHtml(j.job)}</b><span class="kj-tags">${kidJobTags(j)}</span></div>
              <p>${escapeHtml(j.why)}</p>
            </div>
          </div>`).join("")}</div>
      </section>`;
  }
  function kidJobsPdfHTML(ranked, sec) {
    if (typeof pickKidsJobs !== "function") return "";
    const jobs = pickKidsJobs(ranked, 3);
    const top3 = ranked.slice(0, 3);
    return `
      ${sec("05", "나에게 어울리는 직업", "강점 TOP3가 빛날 수 있는 직업이에요. 정해진 길이 아니라, 나를 알아 가는 힌트로 읽어 주세요.")}
      <div class="kj-sub-h">어울리는 직업 TOP3 <span>강점 1위 · 2위 · 3위 컬러에서 하나씩 골랐어요</span></div>
      <div class="kj-top">${jobs.map((j, i) => `
        <div class="kj-card">
          <div class="kj-card-h"><span class="kd-rank kj-rank" style="background:${kidCol(j.c[0]).hex}">${i + 1}</span><b>${escapeHtml(j.job)}</b></div>
          <div class="kj-tags">${kidJobTags(j)}</div>
          <p>${escapeHtml(j.why)}</p>
        </div>`).join("")}</div>
      <div class="kj-sub-h">컬러별로 더 살펴보기</div>
      <div class="kj-rows">${top3.map((c) => { const F = (typeof KIDS_FIELD !== "undefined" && KIDS_FIELD[c.key]) || { field: "", act: [] }; return `
        <div class="kj-row">
          <div class="kj-row-h">${kidDot(c, 14)}<b>${escapeHtml(c.ko)}</b><span class="kd-nm">${escapeHtml(c.strength)}</span><em>${escapeHtml(F.field)}</em></div>
          <div class="kj-chips">${kidsJobsForColor(c.key, 5).map((j) => `<span class="kj-chip">${escapeHtml(j.job)}</span>`).join("")}</div>
          <p class="kj-act"><b>지금 해 볼 수 있는 것</b> ${F.act.map(escapeHtml).join(" · ")}</p>
        </div>`; }).join("")}</div>
      <div class="kj-sub-h">나의 꿈 메모</div>
      <div class="kd-ask kj-memo"><div class="kd-ask-q">나의 직업 TOP3 중 가장 마음에 드는 직업은 무엇인가요? 그 이유를 적어 보세요.</div><div class="kd-line"></div><div class="kd-line"></div><div class="kd-line"></div></div>
      <p class="kd-small">어떤 직업이든 여러 강점이 함께 필요해요. 지금 점수가 낮은 강점도 자라면서 얼마든지 커질 수 있어요.</p>`;
  }
  // kids_25: 결과지 마지막 「종합 평가」 — 앞의 내용을 줄글로 묶음
  function kidFinalParas(ranked, comp, who) {
    const E = escapeHtml;
    const [t1, t2, t3] = ranked;
    const K1 = kidK(t1), K2 = kidK(t2), K3 = kidK(t3);
    const cp = comp.chosen, KC = kidK(cp);
    const q = (t) => `‘${E(t)}’`;
    const low = ranked[ranked.length - 1];
    const jobs = typeof pickKidsJobs === "function" ? pickKidsJobs(ranked, 3) : [];
    const F1 = (typeof KIDS_FIELD !== "undefined" && KIDS_FIELD[t1.key]) || { act: [] };
    const subj = kidSubj(who);
    const p = [];
    p.push(`${subj} 직접 답한 ${CCT_QUESTIONS_SHORT.length}개의 질문을 모아 보면, 가장 자주 쓰는 컬러 강점은 <b style="color:${t1.hex}">${E(t1.ko)}</b>의 ${q(t1.strength)}이에요. 그다음으로 ${E(t2.ko)}의 ${q(t2.strength)}, ${E(t3.ko)}의 ${q(t3.strength)}도 잘 쓰고 있어요. 이 세 가지가 지금의 ${E(who)}${josa(who, "을", "를")} 가장 잘 보여 주는 강점이에요.`);
    p.push(`${E(t1.ko)}${josa(t1.ko, "은", "는")} ${E(K1.one || "")} ${q((K1.shine || [])[0] || "")} 같은 모습에서 이 강점이 잘 드러나요. 여기에 ${E(t2.ko)}${josa(t2.ko, "은", "는")} ${E(K2.one || "")} 그리고 ${E(t3.ko)}${josa(t3.ko, "은", "는")} ${E(K3.one || "")}`);
    p.push(balanceIsHigh(ranked, comp)
      ? `가장 큰 강점과 함께 쓰면 좋은 짝꿍 강점은 ${E(cp.ko)}의 ${q(cp.strength)}이에요. ${E(KC.one || "")} 이미 잘 쓰고 있는 강점이라, ${E(t1.ko)}의 강점과 함께 쓰면 두 강점이 서로를 더 크게 만들어 줘요.`
      : `다만 ${E(t1.ko)}의 강점을 너무 많이 쓰면 ${q((K1.careful || [])[0] || "")} 이럴 때는 짝꿍 강점인 ${E(cp.ko)}의 ${q(cp.strength)}을 함께 꺼내 써 보세요. ${E(KC.one || "")}`);
    if (jobs.length) p.push(`이런 강점은 ${jobs.map((j) => E(j.job)).join(", ")} 같은 일에서 특히 빛날 수 있어요. 직업은 정해진 길이 아니라 내 강점이 빛날 수 있는 곳을 찾아보는 힌트예요. 지금은 ${q(F1.act[0] || "")}처럼 작은 것부터 해 보면 좋아요.`);
    p.push(`점수가 가장 낮게 나온 ${E(low.ko)}의 ${q(low.strength)}은 부족한 것이 아니라 아직 덜 꺼내 쓴 강점이에요. 자라면서 얼마든지 커질 수 있어요. 오늘 알게 된 나의 컬러 강점을 기억하고, 하나씩 더 키워 가 보세요.`);
    return p;
  }
  function kidsName(name) { return name ? `${escapeHtml(name)}님` : "나"; }
  function kidSubj(who) { return who === "나" ? "내가" : who + josa(who.replace(/<[^>]+>/g, ""), "이", "가"); }
  function kidK(c) { return (typeof KIDS !== "undefined" && KIDS[c.key]) || {}; }
  function kidDot(c, size) { const w = size || 12; return `<i class="kd-dot" style="background:${c.hex};width:${w}px;height:${w}px"></i>`; }
  function kidTopLine(ranked, who) {
    const t1 = ranked[0];
    return `${kidSubj(who)} 가장 자주 쓰는 강점은 <b style="color:${t1.hex}">${escapeHtml(t1.ko)}</b>의 ‘${escapeHtml(t1.strength)}’이에요. ` +
      `${escapeHtml(kidK(t1).one || "")} 그다음으로 ${escapeHtml(ranked[1].ko)}의 ‘${escapeHtml(ranked[1].strength)}’, ${escapeHtml(ranked[2].ko)}의 ‘${escapeHtml(ranked[2].strength)}’도 잘 쓰고 있어요.`;
  }
  function kidBalanceHTML(ranked, comp) {
    const t1 = ranked[0], cp = comp.chosen, K1 = kidK(t1), KC = kidK(cp);
    const high = balanceIsHigh(ranked, comp);
    const lead = high
      ? `${escapeHtml(cp.ko)}의 ‘${escapeHtml(cp.strength)}’은 이미 잘 쓰고 있는 강점이에요. ${escapeHtml(t1.ko)}의 강점과 함께 쓰면 두 강점이 서로를 더 크게 만들어 줘요.`
      : `${escapeHtml(t1.ko)}의 강점을 너무 많이 쓰면 ‘${escapeHtml((K1.careful || [])[0] || "")}’ 이럴 때 ${escapeHtml(cp.ko)}의 ‘${escapeHtml(cp.strength)}’을 함께 써 보면 좋아요.`;
    return `
      <div class="kd-bal">
        <div class="kd-bal-head">${kidDot(t1, 16)}<b>${escapeHtml(t1.ko)}</b><span class="kd-plus">+</span>${kidDot(cp, 16)}<b>${escapeHtml(cp.ko)}</b><em>${escapeHtml(cp.strength)}</em><span class="kd-pill">짝꿍 강점</span></div>
        <p class="kd-p">${escapeHtml(KC.one || "")}</p>
        <p class="kd-p">${lead}</p>
        <div class="kd-sub">이렇게 함께 써 봐요</div>
        <ul class="kd-list">${(KC.try || []).slice(0, 2).map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
      </div>`;
  }
  const KIDS_BAL_DEF = "가장 큰 강점을 너무 많이 쓰지 않도록 곁에서 도와주는 짝꿍 강점이에요. 점수가 낮은 강점이라는 뜻이 아니에요.";

  // ---------- multi_3 · 그림 버전 결과 화면 — 컬러(색)를 크게, 그림과 짧은 문장으로 ----------
  const MR_SPEAK_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a4.5 4.5 0 010 7M18.5 6a8 8 0 010 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  function renderMultiResult(scores) {
    resetUsed();
    const ranked = getRanked(scores);
    const top1 = ranked[0];
    const comp = getComplement(top1.key, scores, ranked);
    const cp = comp.chosen;
    autoLogResult(scores, ranked, comp);
    const nm = userName ? escapeHtml(userName) : "나";
    const rawNm = userName || "나";
    const top3 = ranked.slice(0, 3);
    const T = (c) => (window.MULTI_TIE && window.MULTI_TIE[c.key]) || {};
    const SE = (c) => (typeof MULTI_STRENGTH_EN !== "undefined" && MULTI_STRENGTH_EN[c.key]) || "";
    const enLine = (t) => (t ? `<span class="mr-en" lang="en">${escapeHtml(t)}</span>` : "");
    const sayEn = (text) => `<button type="button" class="mr-speak mr-speak--en js-say" data-lang="en-US" data-say="${escapeHtml(text)}" aria-label="Listen in English">${MR_SPEAK_SVG}<span>EN</span></button>`;
    const isNm = (c) => `${c.ko}${josa(c.ko, "이에요", "예요")}`;
    const say = (text) => `<button type="button" class="mr-speak js-say" data-say="${escapeHtml(text)}" aria-label="소리로 듣기">${MR_SPEAK_SVG}<span>듣기</span></button>`;
    const dia = (c) => Math.round(28 + Math.max(0, Math.min(1, (c.score - 1) / 4)) * 40);
    const heroSay = `${rawNm}의 컬러는 ${isNm(top1)}. ${top1.strength}. ${T(top1).text || ""}`;

    resultWrap.innerHTML = `
      <div class="mr-hero" style="--c:${top1.hex}">
        <p class="mr-lead"><b>${nm}</b>의 컬러는 ${enLine(`${userName ? userName + "'s" : "My"} color is`)}</p>
        <div class="mr-blob"><span>${escapeHtml(top1.ko)}<small lang="en">${escapeHtml(top1.en)}</small></span></div>
        <p class="mr-strength">${escapeHtml(top1.strength)}${enLine(SE(top1))}</p>
        <div class="mr-says">${say(heroSay)}${sayEn(`${userName ? userName + "'s" : "My"} color is ${top1.en}. ${SE(top1)}. ${T(top1).en || ""}`)}</div>
      </div>

      <section class="rs-block mr-sec">
        <h2 class="rs-title">나의 컬러 TOP 3 <small class="mr-h-en" lang="en">My Top 3 Colors</small></h2>
        <div class="mr-cards">${top3.map((c, i) => `
          <div class="mr-card" style="--c:${c.hex}">
            <div class="mr-card-head">
              <span class="mr-no">${i + 1}</span>
              <span class="mr-sw"></span>
              <div class="mr-card-nm"><b>${escapeHtml(c.ko)} <small lang="en">${escapeHtml(c.en)}</small></b><em>${escapeHtml(c.strength)}</em>${enLine(SE(c))}</div>
              <div class="mr-says">${say(`${i + 1}번. ${isNm(c)}. ${c.strength}. ${T(c).text || ""}`)}${sayEn(`Number ${i + 1}. ${c.en}. ${SE(c)}. ${T(c).en || ""}`)}</div>
            </div>
            <div class="mr-card-pic">${T(c).pic || ""}</div>
            <p class="mr-card-txt">${escapeHtml(T(c).text || "")}${enLine(T(c).en)}</p>
          </div>`).join("")}
        </div>
      </section>

      <section class="rs-block mr-sec">
        <h2 class="rs-title">나의 13가지 컬러 <small class="mr-h-en" lang="en">My 13 Colors</small></h2>
        <p class="mr-note">동그라미가 <b>클수록</b> 내가 많이 쓰는 컬러예요.${enLine("A bigger circle means I use this color more.")}</p>
        <div class="mr-pal">${ranked.map((c, i) => `
          <div class="mr-pal-i${i < 3 ? " is-top" : ""}">
            <span class="mr-pal-cell"><span class="mr-pal-dot" style="width:${dia(c)}px;height:${dia(c)}px;background:${c.hex}">${i < 3 ? i + 1 : ""}</span></span>
            <b>${escapeHtml(c.ko)}</b><small lang="en">${escapeHtml(c.en)}</small>
          </div>`).join("")}
        </div>
      </section>

      <section class="rs-block mr-sec">
        <h2 class="rs-title">함께 쓰면 좋은 컬러 <small class="mr-h-en" lang="en">A Good Partner Color</small></h2>
        <div class="mr-bal">
          <div class="mr-bal-pair">
            <div class="mr-bal-c" style="--c:${top1.hex}"><span></span><b>${escapeHtml(top1.ko)}</b></div>
            <span class="mr-plus">+</span>
            <div class="mr-bal-c" style="--c:${cp.hex}"><span></span><b>${escapeHtml(cp.ko)}</b></div>
          </div>
          <p class="mr-bal-txt">${escapeHtml(cp.ko)}의 <b>‘${escapeHtml(cp.strength)}’</b>을 함께 쓰면<br/>내 컬러가 더 빛나요.${enLine(`Use ${cp.en} (${SE(cp)}) too, and your color will shine more!`)}</p>
          <div class="mr-card mr-card--bal" style="--c:${cp.hex}">
            <div class="mr-card-pic">${T(cp).pic || ""}</div>
            <div class="mr-bal-row"><p class="mr-card-txt">${escapeHtml(T(cp).text || "")}${enLine(T(cp).en)}</p><div class="mr-says">${say(`함께 쓰면 좋은 컬러는 ${isNm(cp)}. ${cp.strength}. ${T(cp).text || ""}`)}${sayEn(`A good partner color is ${cp.en}. ${SE(cp)}. ${T(cp).en || ""}`)}</div></div>
          </div>
        </div>
      </section>

      <p class="result-note">좋은 컬러, 나쁜 컬러는 없어요.<br/>모든 컬러는 ${nm === "나" ? "나" : nm}의 소중한 힘이에요.<br/><span lang="en">There are no good or bad colors. Every color is your special power.</span></p>
      ${buildResultActionsHTML()}
      <div class="rs-cta-bar" id="rsCtaBar"><button type="button" class="btn btn-primary" id="btnCta">결과지(PDF) 받기</button></div>`;
    resultWrap.querySelectorAll(".js-say").forEach((b) => b.addEventListener("click", () => multiSpeak(b.dataset.say, b.dataset.lang, b)));
    document.getElementById("btnRetry").addEventListener("click", resetApp);
    const btnPdf = document.getElementById("btnPdf");
    if (btnPdf) btnPdf.addEventListener("click", (e) => downloadPdf(scores, ranked, e.currentTarget));
    bindResultCta(scores, ranked);
  }

  function renderKidsResult(scores) {
    if (MULTI_EDITION) return renderMultiResult(scores);
    resetUsed();
    const ranked = getRanked(scores);
    const top1 = ranked[0];
    const comp = getComplement(top1.key, scores, ranked);
    autoLogResult(scores, ranked, comp);
    const who = kidsName(userName);
    const K1 = kidK(top1);
    resultWrap.innerHTML = `
      <div class="result-doc-title">나의 컬러 강점 결과</div>
      <div class="result-hero">
        <p class="lead">${who}의 가장 큰 컬러 강점은</p>
        <h1 style="color:${top1.hex}">${escapeHtml(top1.ko)}</h1>
        <p class="strength-name">${escapeHtml(top1.strength)}</p>
      </div>
      <section class="rs-block">
        <h2 class="rs-title">나의 강점 TOP3</h2>
        <div class="kc-top3 kc-top3--web">${ranked.slice(0, 3).map((c, i) => `
          <div class="kc-rk">
            <span class="kd-rank kc-rk-no" style="background:${c.hex}">${i + 1}</span>
            <div class="kc-rk-body">
              <div class="kc-rk-line"><b>${escapeHtml(c.ko)}</b><em>${f1(c.score)}<small> / 5</small></em></div>
              <span class="kc-rk-nm">${escapeHtml(c.strength)}</span>
              <div class="kc-rk-bar"><i style="width:${Math.max(4, Math.min(100, (c.score - 1) / 4 * 100)).toFixed(1)}%;background:${c.hex}"></i></div>
            </div>
          </div>`).join("")}</div>
        <p class="rs-note kd-note kc-web-lead">${kidTopLine(ranked, who)}</p>
      </section>
      ${kidJobsWebHTML(ranked)}
      <section class="rs-block">
        <h2 class="rs-title">${escapeHtml(top1.ko)} · ${escapeHtml(top1.strength)}</h2>
        <p class="kd-p">${escapeHtml(K1.one || "")}</p>
        <div class="kd-sub">이럴 때 빛나요</div>
        <ul class="kd-list">${(K1.shine || []).map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
      </section>
      <section class="rs-block">
        <h2 class="rs-title">함께 쓰면 좋은 컬러 <small class="mr-h-en" lang="en">A Good Partner Color</small></h2>
        <p class="rs-note">${KIDS_BAL_DEF}</p>
        ${kidBalanceHTML(ranked, comp)}
      </section>
      <p class="result-note">이 결과는 ${kidSubj(who)} 스스로 답한 내용으로 만들었어요.<br/>잘하고 못하고를 나누는 시험이 아니에요. 결과지(PDF)에 더 많은 이야기가 있어요.</p>
      ${buildResultActionsHTML()}
      <div class="rs-cta-bar" id="rsCtaBar"><button type="button" class="btn btn-primary" id="btnCta">결과지(PDF) 받기</button></div>`;
    document.getElementById("btnRetry").addEventListener("click", resetApp);
    const btnPdf = document.getElementById("btnPdf");
    if (btnPdf) btnPdf.addEventListener("click", (e) => downloadPdf(scores, ranked, e.currentTarget));
    bindDisclosureToggles(resultWrap);
    fitRadarToWidth(resultWrap);
    bindResultCta(scores, ranked);
    if (!renderResult._resizeBound) {
      renderResult._resizeBound = true;
      window.addEventListener("resize", () => fitRadarToWidth(resultWrap));
    }
  }

  function buildKidsReportBlocks(scores, ranked, name) {
    const blocks = [];
    const rigid = (html) => blocks.push({ html, flexible: false, pageBreakBefore: false });
    const rigidBreak = (html) => blocks.push({ html, flexible: false, pageBreakBefore: true });
    const top1 = ranked[0];
    const comp = getComplement(top1.key, scores, ranked);
    const who = kidsName(name);
    const top3 = ranked.slice(0, 3);
    const dateStr = new Date().toLocaleString("ko-KR", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
    const sec = (no, title, desc) => `<div class="kd-sec"><b>${no}</b><span>${title}</span></div>${desc ? `<p class="kd-desc">${desc}</p>` : ""}`;

    // 1 · 표지 + 13가지 컬러 강점 (kids_5: 표지 새 디자인)
    const dateOnly = new Date().toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" });
    const ring = (() => {
      const R = 74, C = 90, n = CCT_COLORS.length, gap = 3.2;
      const pt = (deg) => { const r = (deg - 90) * Math.PI / 180; return [(C + R * Math.cos(r)).toFixed(2), (C + R * Math.sin(r)).toFixed(2)]; };
      return `<svg viewBox="0 0 180 180" width="180" height="180" aria-hidden="true">${CCT_COLORS.map((c, i) => {
        const s0 = i * 360 / n + gap / 2, s1 = (i + 1) * 360 / n - gap / 2;
        const [x0, y0] = pt(s0), [x1, y1] = pt(s1);
        const on = top3.some((t) => t.key === c.key);
        return `<path d="M${x0} ${y0} A${R} ${R} 0 0 1 ${x1} ${y1}" fill="none" stroke="${c.hex}" stroke-width="${on ? 16 : 9}" stroke-linecap="butt" opacity="${on ? 1 : 0.45}"/>`;
      }).join("")}</svg>`;
    })();
    rigid(`
      <div class="kc-hero">
        <div class="kc-hero-txt">
          <div class="kc-kicker"><span class="kc-tag">CCT</span><span class="kc-ktxt">그림 컬러 강점 검사</span></div>
          <div class="kc-title"><span class="kc-name">${who}</span>의<br />컬러 강점 보고서</div>
          <div class="kc-meta">
            <div><i>검사한 날</i><b>${dateOnly}</b></div>
            <div><i>질문</i><b>${CCT_QUESTIONS_SHORT.length}개</b></div>
            <div><i>살펴본 강점</i><b>13가지</b></div>
          </div>
        </div>
        <div class="kc-ring">${ring}
          <div class="kc-ring-in"><i>가장 큰 강점</i><b style="color:${top1.hex}">${escapeHtml(top1.ko)}</b><span>${f1(top1.score)}점</span></div>
        </div>
      </div>
      <div class="kc-intro">
        <p>사람은 누구나 여러 가지 <b>컬러 강점</b>을 가지고 있어요. 이 보고서는 ${kidSubj(who)} 직접 답한 ${CCT_QUESTIONS_SHORT.length}개의 질문으로, 13가지 컬러 강점 가운데 ${kidSubj(who)} 자주 쓰는 강점을 알려 줘요.</p>
        <p class="kc-intro-sub">점수가 높은 강점은 지금 잘 쓰고 있는 것이고, 낮은 강점은 아직 덜 꺼내 쓴 것이에요. 좋고 나쁜 컬러는 없어요.</p>
      </div>`);
    rigid(`
      ${sec("01", "나의 13가지 컬러 강점", "그림에서 바깥쪽으로 멀리 나간 컬러일수록 자주 쓰는 강점이에요.")}
      <div class="kd-overview kc-overview">
        <div class="rp-radar-card">${buildRadarChartHTML(scores)}</div>
        <div class="kc-top3">
          <div class="kc-top3-h"><span>나의 강점 TOP3</span></div>${top3.map((c, i) => `
          <div class="kc-rk">
            <span class="kd-rank kc-rk-no" style="background:${c.hex}">${i + 1}</span>
            <div class="kc-rk-body">
              <div class="kc-rk-line"><b>${escapeHtml(c.ko)}</b><em>${f1(c.score)}<small> / 5</small></em></div>
              <span class="kc-rk-nm">${escapeHtml(c.strength)}</span>
              <div class="kc-rk-bar"><i style="width:${Math.max(4, Math.min(100, (c.score - 1) / 4 * 100)).toFixed(1)}%;background:${c.hex}"></i></div>
            </div>
          </div>`).join("")}</div>
      </div>
      <div class="kc-sum"><div class="kc-sum-h">한눈에 보기</div><p>${kidTopLine(ranked, who)}</p></div>`);

    // 2 · 나의 강점 TOP3 자세히 보기 (카드마다 한 블록)
    top3.forEach((c, i) => {
      const K = kidK(c);
      const html = `
        ${i === 0 ? sec("02", "나의 강점 TOP3", "TOP3 강점이 언제 빛나는지, 어떻게 더 키울 수 있는지, 너무 많이 쓰면 어떤지 살펴봐요.") : ""}
        <div class="kd-card" style="--kd:${c.hex}">
          <div class="kd-card-head"><span class="kd-rank" style="background:${c.hex}">${i + 1}</span><b>${escapeHtml(c.ko)}</b><span class="kd-nm">${escapeHtml(c.strength)}</span><em class="kd-sc">${f1(c.score)}<small> / 5</small></em></div>
          <p class="kd-p kd-one">${escapeHtml(K.one || "")}</p>
          <div class="kd-cols">
            <div><div class="kd-sub kd-sub--shine">이럴 때 빛나요</div><ul class="kd-list">${(K.shine || []).map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul></div>
            <div><div class="kd-sub kd-sub--try">이렇게 해 봐요</div><ul class="kd-list">${(K.try || []).slice(0, 2).map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
                 <div class="kd-sub kd-sub--care">너무 많이 쓰면</div><ul class="kd-list kd-list--care">${(K.careful || []).map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul></div>
          </div>
        </div>`;
      i === 0 ? rigidBreak(html) : rigid(html);
    });
    rigid(`
      <div class="kj-sub-h kd-memo-h">나의 강점 메모</div>
      <div class="kd-ask kj-memo"><div class="kd-ask-q">나의 강점 TOP3 중 가장 마음에 드는 강점은 무엇인가요? 그 이유를 적어 보세요.</div><div class="kd-line"></div><div class="kd-line"></div></div>`);

    // 3 · 함께 쓰면 좋은 강점 + 13가지 점수 (kids_25: 친구·가족 / 이번 주 도전 / 나에게 물어보기 삭제)
    rigidBreak(`
      ${sec("03", "함께 쓰면 좋은 컬러", KIDS_BAL_DEF)}
      ${kidBalanceHTML(ranked, comp)}`);
    rigid(`
      <div class="kd-gap"></div>
      ${sec("04", "13가지 컬러 강점 점수", "점수는 1점부터 5점까지예요. 다른 친구와 견주는 점수가 아니라, 내 안에서 어떤 강점을 더 자주 쓰는지 보여 줘요.")}
      <div class="bar-chart kd-bars"><div class="kd-bars-h">나의 강점 TOP3</div>${ranked.slice(0, 3).map((c, i) => buildScoreBarRowHTML(c, i)).join("")}<div class="kd-bars-h kd-bars-h--rest">그 밖의 컬러 강점</div>${ranked.slice(3).map((c, i) => buildScoreBarRowHTML(c, i + 3)).join("")}</div>`);

    // 4 · 나에게 어울리는 직업
    rigidBreak(kidJobsPdfHTML(ranked, sec));

    // 5 · 종합 평가 (줄글, 큰 글씨) + 알아 두세요
    rigidBreak(`
      ${sec("06", "종합 평가", "")}
      <div class="kf-text">${kidFinalParas(ranked, comp, who).map((t) => `<p>${t}</p>`).join("")}</div>
      <div class="rp-disclaimer kd-note-box">
        <b>알아 두세요</b><br/>
        이 결과는 ${kidSubj(who)} 지금 스스로 답한 내용으로 만든 거예요. 자라면서, 그리고 상황에 따라 달라질 수 있어요.
        잘하고 못하고를 나누는 시험이 아니고, 마음의 병을 알아보는 검사도 아니에요. 나를 알아 가는 데 도움이 되는 이야기로 읽어 주세요.
      </div>`);
    return blocks;
  }

  function buildReportBlocks(scores, ranked, name) {
    if (KIDS_EDITION) return buildKidsReportBlocks(scores, ranked, name);
    const blocks = [];
    const rigid = (html) => blocks.push({ html, flexible: false, pageBreakBefore: false });
    // Like rigid(), but forces a fresh page before this block even if the
    // current page has room left — used to keep "보완 컬러 심층 분석" from
    // starting mid-page right under the TOP3 comparison section.
    const rigidBreak = (html) => blocks.push({ html, flexible: false, pageBreakBefore: true });
    const flexible = (html) => blocks.push({ html, flexible: true, pageBreakBefore: false });

    const top1 = ranked[0];
    const comp = getComplement(top1.key, scores, ranked);
    resetUsed();
    const dateStr = new Date().toLocaleString("ko-KR", {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    rigid(`
      <div class="rp-cover">
        <div class="rp-kicker">CCT COLOR CHARACTER STRENGTHS TEST</div>
        <div class="rp-title">${name ? escapeHtml(name) + "님의 " : ""}컬러 성격강점 결과 리포트</div>
        <div class="rp-swatchbar">${CCT_COLORS.map((c) => `<span style="background:${c.hex}"></span>`).join("")}</div>
        <div class="rp-date">검사 일시 · ${dateStr}</div>
      </div>
    `);

    let overviewBlock = `<div class="section-title">13 컬러 전체 프로파일</div>`;
    overviewBlock += `<div class="section-desc">13개 컬러 점수를 한눈에 보여 주는 전체 그림이에요. 점수는 컬러마다 문항 답(1~5점)의 평균이고, 다른 사람과 비교하기보다 내 13개 컬러 가운데 상대적으로 높은 컬러를 중심으로 읽어요.</div>`;
    overviewBlock += `<div class="rp-overview">`;
    overviewBlock += `<div class="rp-radar-card">${buildRadarChartHTML(scores)}</div>`;
    overviewBlock += buildProfileSummaryHTML(ranked, top1, comp);
    overviewBlock += `</div>`;
    // A skimmable "at a glance" recap (TOP3 + complement cards, top domain,
    // axis leanings) fills the spot the raw 13-color bar list used to sit in —
    // that list now lives in its own section at the very end of the report
    // (see the "컬러별 상세 점수" rigid block below, near the disclaimer).
    overviewBlock += buildProfileQuickSummaryHTML(ranked, comp, scores);
    rigid(overviewBlock);

    // TOP3 comparison (Enneagram-style comparative summary): compares the top 3
    // strength colors side by side, plus additional context (collective axis
    // tilt, scenarios where the combo shines) to make good use of the page.
    // Split rather than one monolith: with longer per-color text this section
    // grew past a single page (measured 285mm against a 261mm usable height) and
    // its tail was clipped. Two rigid halves each fit comfortably.
    rigid(`<div class="section-title">TOP 3 강점 컬러 비교</div>${buildTop3CompareHTML(ranked)}`);
    rigid(buildTop3PersonaHTML(ranked));

    // The complement color gets its own growth-focused deep dive (healthy/overuse,
    // example usage, growth question) — reusing the same intro/detail split as
    // before so the page-fill pass can still place the two halves independently.
    // rigidBreak() forces this to start on a fresh page rather than continuing
    // wherever the TOP3 comparison page happened to leave off.
    // ONE rigid block: title + rationale + the color card's intro AND detail
    // halves together. Previously the detail half ("건강할 때 / 과도할 때 /
    // 예시") was a separate block and reliably spilled onto the next page,
    // leaving the card cut off right after its "이 강점이 드러나는 모습"
    // heading. The Venn diagram that used to sit here moved to the synergy
    // section below, which is what freed the vertical room for this to fit.
    // Two halves again — as one block this measured 285mm on longer profiles.
    // 균형 컬러 (요청서 9장): ① 주요 강점 ② 지나치게 쓰일 때 ③ 왜 이 균형컬러인가 ④ 일상 활용
    rigidBreak(
      `<div class="section-title">균형 컬러</div><p class="section-desc">${escapeHtml(balanceIsHigh(ranked, comp) ? BAL_DEF_HIGH : BAL_DEF)}</p>${colorSectionHeroHTML(comp.chosen, "균형 컬러 · 함께 써 볼 자원")}${buildBalanceGuideHTML(ranked, comp, scores)}`
    );
    // 관계 페이지에 쓸 문장을 먼저 정해 둔다(실전 지침과 겹치지 않게) — 배치는 아래 원래 순서대로
    const relHtml = ranked.length >= 2 ? buildRelationStrengthHTML(ranked, comp) : "";

    // Concrete, actionable guidance: how to use the TOP3 strengths, warning signs
    // of overuse, and a short weekly practice checklist.
    // Each of these three owns a full page from here on, per the report layout:
    // 실전 지침 → 시너지 → 관계 → 6대 강점영역 → 점수 부록.
    const actionParts = buildActionGuidePartsHTML(ranked, comp, scores);
    rigidBreak(`<div class="section-title">실전 지침</div>${actionParts[0]}`);
    rigid(actionParts[1]);

    // ---- Flexible supplementary section (domains / axes) ----
    // Split into small chunks so generatePdf() can slot them into whatever
    // leftover page space the rigid sections above leave behind. The raw
    // 13-color score bars used to be flexible chunks defined alongside these,
    // which meant they could get pulled into the gap between the complement
    // intro and its own detail half (or after the action guide), interrupting
    // an unrelated section mid-flow — see the dedicated rigid appendix near
    // the end of this function for where that list lives now.
    const domainScores = computeDomainScores(scores);
    let domainBlock = `<div class="section-title">6대 강점영역</div>`;
    domainBlock += `<div class="section-desc">CCT에서는 13개의 컬러강점을 해석의 편의를 위해 6개의 강점영역으로 분류해요. 개별 컬러 점수와 함께 참고용으로 보시면 돼요.</div>`;
    domainBlock += buildDomainReadHTML(domainScores, ranked);
    domainBlock += `<div class="domain-grid">`;
    domainScores.forEach((d) => {
      const pct = Math.max(4, ((d.value - 1) / 4) * 100);
      domainBlock += `
        <div class="domain-row">
          <div class="dname">${d.name}</div>
          <div class="dtrack"><div class="dfill" style="width:${pct}%"></div></div>
          <div class="dscore">${d.value.toFixed(1)}</div>
        </div>
      `;
    });
    domainBlock += `</div>`;
    // Each domain's meaning (CCT_DOMAINS.desc) plus the individual colors that
    // were averaged to produce its bar above, each with its own score. That
    // second part matters: a domain average alone can look flat while hiding a
    // big spread between its member colors, and this makes the composition
    // visible without flipping to the appendix. Two-column card grid so this
    // fills the page it sits on rather than trailing off half way down.
    domainBlock += `<div class="domain-legend">`;
    domainBlock += `<div class="dl-heading">각 영역의 의미와 구성 컬러</div>`;
    domainBlock += `<div class="dl-grid">`;
    domainScores.forEach((d) => {
      const chips = d.colors
        .map((k) => {
          const c = cctColorByKey(k);
          return `
            <div class="dl-chip">
              <span class="dl-dot" style="background:${c.hex}"></span>
              <span class="dl-chip-name">${escapeHtml(c.ko)} · ${escapeHtml(c.strength)}</span>
              <span class="dl-chip-score">${scores[k].toFixed(1)}</span>
            </div>`;
        })
        .join("");
      // A domain average can hide a wide spread between its member colors — e.g.
      // 3.6 and 2.0 average to a flat-looking 2.8. Say so explicitly rather than
      // letting the single bar above imply the whole area sits at one level.
      const memberScores = d.colors.map((k) => scores[k]);
      const hi = Math.max(...memberScores);
      const lo = Math.min(...memberScores);
      const spread = Math.round((hi - lo) * 10) / 10;
      // 영역마다 구성 컬러의 실제 모습을 한 문장으로 (같은 안내문이 여섯 번 반복되지 않게)
      let readNote;
      const mem = d.colors.map((k) => cctColorByKey(k)).sort((a, b) => scores[b.key] - scores[a.key]);
      const hiC = mem[0], loC = mem[mem.length - 1];
      if (d.colors.length === 1) {
        readNote = `${escapeHtml(hiC.ko)} 한 컬러로 이루어져, 영역 점수가 곧 ${escapeHtml(hiC.ko)}의 점수예요.`;
      } else if (spread >= 1.0) {
        readNote = `${escapeHtml(hiC.ko)}(${f1(scores[hiC.key])})${josa(hiC.ko, "과", "와")} ${escapeHtml(loC.ko)}(${f1(scores[loC.key])})의 차이가 ${spread.toFixed(1)}점으로 커요. 이 영역에서는 ${escapeHtml(hiC.ko)}의 ${escapeHtml(hiC.strength)} 쪽을 주로 쓰고 있어요.`;
      } else if (spread >= 0.4) {
        readNote = `${escapeHtml(hiC.ko)}의 ${escapeHtml(hiC.strength)}${josa(hiC.strength, "이", "가")} 가장 높아(${f1(scores[hiC.key])}), 이 영역에서는 ${escapeHtml(hiC.strength)} 쪽이 먼저 쓰이는 편이에요.`;
      } else {
        readNote = `${mem.map((c) => `${escapeHtml(c.ko)} ${f1(scores[c.key])}`).join(" · ")}로 점수가 비슷해, 이 영역의 힘을 고르게 쓰는 편이에요.`;
      }

      domainBlock += `
        <div class="dl-card">
          <div class="dl-card-head">
            <div class="dl-name">${escapeHtml(d.name)}</div>
            <div class="dl-score">${d.value.toFixed(1)}</div>
          </div>
          <div class="dl-desc">${escapeHtml(d.desc)}</div>
          <div class="dl-chips">${chips}</div>
          <div class="dl-note">${readNote}</div>
        </div>
      `;
    });
    domainBlock += `</div></div>`;
    // NOT emitted here — this block now rides along on the score-appendix page
    // (see rigidBreak below), directly above "컬러별 상세 점수", because the two
    // are both reference tables and read better together at the back.

    // Rigid so the Venn, the comparison table and the three explanation rows
    // can never be split across a page. This is where the Venn diagram lives
    // now — it belongs with the comparison rather than above the complement
    // card, and moving it is what let the complement section fit one page.
    rigidBreak(`
      <div class="section-title">강점 컬러와 균형 컬러</div>
      <p class="section-desc">가장 높은 강점과 균형 컬러를 나란히 놓고, 두 자원을 함께 써 볼 수 있는 장면을 정리했어요.</p>
      ${buildSynergyVennHTML(top1, comp.chosen)}
      ${buildColorCompareTableHTML(ranked[0], comp.chosen)}
    `);
    rigid(buildStrengthBalanceHTML(ranked[0], comp.chosen));

    if (ranked.length >= 2) {
      // These boxes are about OTHER PEOPLE — whoever has those colors as their
      // strengths — not about more of the reader's own colors.
      rigidBreak(`
        <div class="section-title">나의 강점이 관계에서 나타나는 방식</div>
        <p class="section-desc">특정 컬러의 사람과 잘 맞는지, 불편한지를 정하지 않아요. 내 강점이 사람들과 함께할 때 어떻게 쓰이는지와, 함께 살펴보면 좋은 점을 정리했어요.</p>
        ${relHtml}
      `);
    }

    // 6대 강점영역 + the meaning of each domain, as a page of its own directly
    // before the raw score appendix.
    rigidBreak(domainBlock);

    // Full color-by-color score list, as its own dedicated appendix at the very
    // end of the report (rigid, not flexible — so unlike before, it can never
    // get pulled forward to patch a gap in an earlier section). The profile
    // page up front now shows the condensed "한눈에 보는 요약" instead; this is
    // for anyone who wants every raw number. rigidBreak() on the first chunk
    // forces this appendix to always start on its own fresh page rather than
    // tacking onto whatever room the preceding section happened to leave behind.
    const barRowsHtml = ranked.map((c, i) => buildScoreBarRowHTML(c, i));
    const CHUNK = 5;
    for (let i = 0; i < barRowsHtml.length; i += CHUNK) {
      const chunk = barRowsHtml.slice(i, i + CHUNK).join("");
      let html = i === 0 ? `<div class="section-title">컬러별 상세 점수 (13개 전체)</div>` : "";
      html += `<div class="bar-chart">${chunk}</div>`;
      if (i === 0) {
        // Fresh page: 6대 강점영역 + its legend own the page before this one.
        rigidBreak(html);
      } else {
        rigid(html);
      }
    }

    rigid(`
      <div class="disclaimer">
        <b>해석 고지</b><br/>
        CCT 결과는 개인의 현재 자기보고를 기반으로 한 성격강점 프로파일이에요. 상황·환경·역할 및 시기에 따라 결과는 달라질 수 있어요.
        본 결과는 정신건강 문제나 성격장애를 진단하기 위한 자료가 아니며, 자기이해·교육·코칭을 위한 참고자료로 활용하는 것을 권장해요.
      </div>
    `);

    return blocks;
  }

  // Page geometry (mm) — margins are applied here, not inside the rendered blocks,
  // so a block's own canvas is pure content and can be placed anywhere on the page.
  const PDF_PAGE_W = 210;
  const PDF_PAGE_H = 297;
  const PDF_MARGIN_X = 16;
  const PDF_MARGIN_TOP = 18;
  const PDF_MARGIN_BOTTOM = 18;
  const PDF_BLOCK_GAP = 5;
  const PDF_CONTENT_W = PDF_PAGE_W - PDF_MARGIN_X * 2;

  // Builds the jsPDF document in-memory (no download, no button/UI side effects)
  // and returns { doc, fileName, pdfBase64 }. Used by both the v1 download
  // button and the background admin-logging call, so the actual heavy
  // html2canvas rendering only ever runs once per completed test (see
  // getPdfDoc's caching below).
  // ---------- 휴대폰 '글자 자동 확대' 감지 · 격리 렌더링 (2026-10-08) ----------
  // ④ 감지: 보이지 않는 곳에 PDF와 같은 너비(760px)의 긴 문단과, 화면보다 좁은 짧은 문장을 두고
  //    같은 글자의 실제 폭을 비교합니다. 넓은 문단 쪽만 커져 있으면 자동 확대가 일어난 것입니다.
  // ⑤ 격리: 확대가 감지되면 PDF를 화면 속 별도 창(iframe, 화면 기준 너비 = PDF 너비)에서 그립니다.
  // ⑥ 안내: 그래도 커져 있으면 크롬 등에서 열어 저장하도록 안내하고, 시트 "버전" 열에 기록합니다.
  const BOOST_LIMIT = 1.08;
  const BOOST_SAMPLE = "가나다라마바사아자차카타파하";
  function measureTextBoost(doc) {
    doc = doc || document;
    let wrap = null, narrow = null;
    try {
      wrap = doc.createElement("div");
      wrap.className = "pdf-report";
      wrap.setAttribute("aria-hidden", "true");
      wrap.style.webkitTextSizeAdjust = "none";
      wrap.style.textSizeAdjust = "none";
      wrap.style.maxHeight = "1000000px";
      const longText = "자신의 판단과 능력을 믿고 선택하는 힘이 지금의 나를 이끄는 중심축으로 나타났습니다. ".repeat(12);
      wrap.innerHTML = `<p style="font-size:13px;line-height:1.6;margin:0">${longText}<span class="bp-a" style="white-space:nowrap">${BOOST_SAMPLE}</span></p>`;
      narrow = doc.createElement("div");
      narrow.className = "pdf-report";
      narrow.setAttribute("aria-hidden", "true");
      narrow.style.cssText = "width:150px;max-height:200px;overflow:hidden";
      narrow.innerHTML = `<p style="font-size:13px;line-height:1.6;margin:0"><span class="bp-b" style="white-space:nowrap">${BOOST_SAMPLE}</span></p>`;
      doc.body.appendChild(wrap);
      doc.body.appendChild(narrow);
      const a = wrap.querySelector(".bp-a").getBoundingClientRect().width;
      const b = narrow.querySelector(".bp-b").getBoundingClientRect().width;
      const fs = parseFloat(doc.defaultView.getComputedStyle(wrap.querySelector("p")).fontSize) || 13;
      const r = Math.max(b > 0 ? a / b : 1, fs / 13);
      return Math.round(r * 100) / 100;
    } catch (e) {
      return 1;
    } finally {
      if (wrap) wrap.remove();
      if (narrow) narrow.remove();
    }
  }

  // PDF를 그릴 별도 창(같은 주소, 화면에는 보이지 않음). 이 창의 화면 기준 너비는 800px이라
  // 760px 문단이 '화면보다 넓은 문단'이 되지 않습니다.
  async function createIsolatedPdfHost() {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.style.cssText = "position:fixed;left:-12000px;top:0;width:800px;height:1200px;border:0;opacity:0;pointer-events:none";
    const cssHref = new URL("css/style.css", document.baseURI).href;
    // html2canvas도 이 창 안에서 따로 불러 씁니다 (바깥 창의 html2canvas로 안쪽을 그리면 작은 글씨의 띄어쓰기가 붙는 문제가 있었음)
    const h2cSrc = new URL("js/vendor/html2canvas.min.js", document.baseURI).href;
    iframe.srcdoc = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=800"><link rel="stylesheet" href="${cssHref}"><script src="${h2cSrc}"><\/script></head><body style="margin:0;background:#fff;-webkit-text-size-adjust:none;text-size-adjust:none"></body></html>`;
    const loaded = new Promise((res) => {
      iframe.addEventListener("load", res, { once: true });
      setTimeout(res, 5000);
    });
    document.body.appendChild(iframe);
    await loaded;
    const doc = iframe.contentDocument;
    // 글꼴(Pretendard 5가지 굵기)을 모두 미리 불러옵니다 — 쓰는 순간에 불러오면 첫 렌더에서 대체 글꼴로 그려져 띄어쓰기가 붙는 일이 있음
    try {
      if (doc.fonts) {
        const faces = [];
        doc.fonts.forEach((f) => faces.push(f.load().catch(() => {})));
        await Promise.all(faces);
        if (doc.fonts.ready) await doc.fonts.ready;
      }
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 60));
    return { iframe, doc, html2canvas: iframe.contentWindow && iframe.contentWindow.html2canvas };
  }

  // 결과마다 한 번만 확인합니다: { before: 본 화면 확대 배율, after: 격리 창 확대 배율, isolate: 격리 필요 여부 }
  let boostStatusPromise = null;
  function getBoostStatus() {
    // 점검용: 주소 끝에 ?pdfiso=1 을 붙이면 확대가 없어도 별도 창 방식으로 PDF를 만듭니다.
    if (!boostStatusPromise && /[?&]pdfiso=1/.test(window.location.search)) {
      boostStatusPromise = Promise.resolve({ before: 1, after: 1, isolate: true });
    }
    // 점검용: ?pdfiso=2 는 '보정해도 커지는 기기'를 흉내 내어 안내 창을 띄웁니다.
    if (!boostStatusPromise && /[?&]pdfiso=2/.test(window.location.search)) {
      boostStatusPromise = Promise.resolve({ before: 1.5, after: 1.5, isolate: true });
    }
    if (!boostStatusPromise) {
      boostStatusPromise = (async () => {
        const before = measureTextBoost(document);
        if (before <= BOOST_LIMIT) return { before, after: before, isolate: false };
        let after = before;
        try {
          const host = await createIsolatedPdfHost();
          after = measureTextBoost(host.doc);
          host.iframe.remove();
        } catch (e) {}
        return { before, after, isolate: true };
      })();
    }
    return boostStatusPromise;
  }
  // 시트 "버전" 열에 덧붙이는 짧은 표시 (확대가 없으면 빈 문자열 — 앞부분 v1/v2/v3는 그대로라 폴더 분류에 영향 없음)
  function boostTag(st) {
    if (!st || st.before <= BOOST_LIMIT) return "";
    return ` · 글자확대 ${st.before.toFixed(2)}배→${st.after <= BOOST_LIMIT ? "보정됨" : "보정 안 됨"}`;
  }
  function showBoostNotice() {
    let el = document.getElementById("boostHint");
    if (!el) {
      el = document.createElement("div");
      el.id = "boostHint";
      el.className = "inapp-hint";
      el.innerHTML = `
        <div class="inapp-hint-card">
          <div class="inapp-hint-title">PDF 글자가 크게 저장되었을 수 있어요</div>
          <p class="inapp-hint-text">이 휴대폰의 글자 크기 설정 때문에 PDF 일부 문단이 커지고 빈칸이 생겼을 수 있어요. <b>크롬(또는 삼성 인터넷)</b>에서 결과를 열어 다시 저장하면 정상으로 저장돼요. 검사를 다시 하실 필요는 없어요.</p>
          <div class="inapp-hint-actions">
            <button type="button" class="inapp-btn" id="bhOpen">다른 브라우저에서 결과 열기</button>
            <button type="button" class="inapp-btn inapp-btn-ghost" id="bhClose">닫기</button>
          </div>
        </div>`;
      document.body.appendChild(el);
      el.querySelector("#bhClose").addEventListener("click", () => el.classList.remove("is-open"));
      el.querySelector("#bhOpen").addEventListener("click", () => {
        const url = el.dataset.resultUrl || window.location.href;
        if (!openInExternalBrowser(url)) copyCurrentLink(url).then((ok) => {
          el.querySelector("#bhOpen").textContent = ok ? "결과 링크를 복사했어요. 크롬에 붙여 넣어 주세요" : "주소창의 링크를 크롬에서 열어 주세요";
        });
      });
    }
    el.dataset.resultUrl = lastResultUrl || window.location.href;
    el.classList.add("is-open");
  }
  let lastResultUrl = "";

  async function buildPdfDoc(scores, ranked) {
    const blocks = buildReportBlocks(scores, ranked, userName);

    // ④⑤ 글자 자동 확대 확인 → 확대되는 휴대폰이면 별도 창(iframe)에서 그림
    const boost = await getBoostStatus();
    const isoHost = boost.isolate && boost.after <= BOOST_LIMIT ? await createIsolatedPdfHost() : null;
    const hostDoc = isoHost ? isoHost.doc : document;
    const h2c = (isoHost && isoHost.html2canvas) || html2canvas;
    const container = hostDoc.createElement("div");
    container.className = "pdf-report";
    // 휴대폰의 글자 자동 확대(텍스트 자동 크기 조정)를 끕니다 — PDF 문단이 커져 쪽이 늘어나는 문제 방지
    container.style.webkitTextSizeAdjust = "none";
    container.style.textSizeAdjust = "none";
    container.style.maxHeight = "1000000px"; // 글자 자동 확대가 이 영역을 건너뛰게 함
    // 안드로이드: PDF를 그리는 동안만 화면 기준 너비를 PDF 너비(800px)로 넓혀, 화면보다 넓은 문단을
    // 키우는 '글자 자동 확대'가 작동할 이유를 없앱니다. 끝나면 원래대로 되돌립니다.
    const vpMeta = /Android/i.test(navigator.userAgent) ? document.querySelector('meta[name="viewport"]') : null;
    const vpPrev = vpMeta ? vpMeta.getAttribute("content") : null;
    if (vpMeta) {
      vpMeta.setAttribute("content", "width=800");
      await new Promise((r) => setTimeout(r, 120));
    }
    hostDoc.body.appendChild(container);

    try {
      // ---- Pass 1: measure every block by rendering it to its own canvas ----
      const rendered = [];
      for (let i = 0; i < blocks.length; i++) {
        // wrap in a small bottom-padding buffer so no block's last line of text/glyphs
        // ever sits perfectly flush against the captured canvas edge (which can clip
        // descenders/full-width Hangul glyphs even though CSS overflow is "visible").
        container.innerHTML = `<div class="pdf-block-pad">${blocks[i].html}</div>`;
        await new Promise((r) => setTimeout(r, 30)); // allow layout/paint

        const canvas = await h2c(container, {
          scale: 2,
          backgroundColor: "#ffffff",
          useCORS: true,
          windowWidth: container.scrollWidth,
        });

        rendered.push({
          imgData: canvas.toDataURL("image/jpeg", 0.82),
          imgH: (canvas.height * PDF_CONTENT_W) / canvas.width,
          flexible: blocks[i].flexible,
          pageBreakBefore: !!blocks[i].pageBreakBefore,
        });
      }

      // ---- Pass 2: place blocks, gap-filling with flexible blocks to avoid
      // leaving large blank space at the bottom of a page. Rigid blocks (cover,
      // overview, TOP3 compare, complement deep-dive, action guide, combo read,
      // disclaimer) always stay in their original relative order; flexible
      // blocks (chart/domain/axis chunks) can be pulled forward out of order to
      // fill whatever gap a rigid block leaves behind. ----
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ unit: "mm", format: "a4" });
      let cursorY = PDF_MARGIN_TOP;
      let isFirstOnPage = true;
      const queue = rendered.slice();

      const USABLE_H = PDF_PAGE_H - PDF_MARGIN_TOP - PDF_MARGIN_BOTTOM;

      let onPage = 0; // 지금 페이지에 놓인 블록 수
      const place = (block, fitH) => {
        // Safety net. The branch below places a block unconditionally when it is
        // first on a fresh page, which for a block TALLER than the page meant it
        // was drawn past the bottom edge and silently clipped — text ran under
        // the footer and off the sheet. Any block that cannot fit is scaled down
        // to the usable height instead (and re-centred horizontally, since it
        // then becomes narrower than the text column). Shrinking a section a few
        // percent is always preferable to losing its last lines.
        let w = PDF_CONTENT_W;
        let h = block.imgH;
        if (h > USABLE_H) {
          w = PDF_CONTENT_W * (USABLE_H / h);
          h = USABLE_H;
        }
        if (fitH && h > fitH) {
          w = w * (fitH / h);
          h = fitH;
        }
        const x = PDF_MARGIN_X + (PDF_CONTENT_W - w) / 2;
        doc.addImage(block.imgData, "JPEG", x, cursorY, w, h);
        cursorY += h + PDF_BLOCK_GAP;
        isFirstOnPage = false;
        onPage++;
      };

      while (queue.length) {
        const head = queue[0];

        // A block flagged pageBreakBefore (e.g. "보완 컬러 심층 분석") always
        // starts a fresh page, even if the current page still has room left.
        if (head.pageBreakBefore && !isFirstOnPage) {
          doc.addPage();
          cursorY = PDF_MARGIN_TOP;
          isFirstOnPage = true;
          onPage = 0;
        }

        const availableH = PDF_PAGE_H - PDF_MARGIN_BOTTOM - cursorY;

        if (isFirstOnPage || head.imgH <= availableH) {
          place(head);
          queue.shift();
          continue;
        }

        // 첫 페이지에 제목(표지 머리)만 남고 본문이 2쪽으로 넘어가지 않도록:
        // 제목 바로 다음 블록이 조금(최대 15%) 넘치면 살짝 줄여서 첫 페이지에 함께 싣습니다.
        if (doc.getNumberOfPages() === 1 && onPage === 1 && head.imgH * 0.85 <= availableH) {
          place(head, availableH);
          queue.shift();
          continue;
        }

        // head doesn't fit the remaining space on this (non-fresh) page — look
        // for a flexible block anywhere later in the queue that DOES fit, and
        // place it here instead of leaving the gap blank.
        let fillIdx = -1;
        for (let k = 1; k < queue.length; k++) {
          if (queue[k].flexible && queue[k].imgH <= availableH) { fillIdx = k; break; }
        }

        if (fillIdx !== -1) {
          place(queue[fillIdx]);
          queue.splice(fillIdx, 1);
        } else {
          doc.addPage();
          cursorY = PDF_MARGIN_TOP;
          isFirstOnPage = true;
          onPage = 0;
        }
      }

      // ---- Page footers ----
      // Drawn as images, not doc.text(): jsPDF's built-in fonts have no Hangul
      // glyphs, so "럽리뷔 코칭진튰" would come out as garbage. Rendering after
      // pagination is what makes "n / total" possible at all — the total isn't
      // known until every block has been placed.
      const totalPages = doc.getNumberOfPages();
      const footerW = PDF_CONTENT_W;
      for (let pageNo = 1; pageNo <= totalPages; pageNo++) {
        container.innerHTML = `
          <div class="rp-pagefoot">
            <span class="rp-pagefoot-name">럽리브 컬러코칭센터</span>
            <span class="rp-pagefoot-num"><em class="rp-pagefoot-ver">multi_4</em>${pageNo} / ${totalPages}</span>
          </div>`;
        await new Promise((r) => setTimeout(r, 10));
        const fCanvas = await h2c(container, {
          scale: 2,
          backgroundColor: "#ffffff",
          useCORS: true,
          windowWidth: container.scrollWidth,
        });
        const footerH = (fCanvas.height * footerW) / fCanvas.width;
        doc.setPage(pageNo);
        doc.addImage(
          fCanvas.toDataURL("image/jpeg", 0.82),
          "JPEG",
          PDF_MARGIN_X,
          PDF_PAGE_H - PDF_MARGIN_BOTTOM + 4,
          footerW,
          footerH
        );
      }

      const fileName = `CCT_결과리포트${userName ? "_" + userName : ""}.pdf`;
      const pdfBase64 = doc.output("datauristring"); // "data:application/pdf;base64,...."
      return { doc, fileName, pdfBase64 };
    } finally {
      container.remove();
      if (isoHost) isoHost.iframe.remove();
      if (vpMeta) vpMeta.setAttribute("content", vpPrev);
    }
  }

  // Caches the in-flight/completed build so the same completed test never
  // re-renders the whole PDF twice (once for background admin-logging, once
  // for a v1 user's manual download click) — both callers await this same
  // promise. Reset on retake (see startQuiz).
  let pdfDocPromise = null;
  function getPdfDoc(scores, ranked) {
    if (!pdfDocPromise) pdfDocPromise = buildPdfDoc(scores, ranked);
    return pdfDocPromise;
  }

  // v1-only: lets the user download their own PDF immediately.
  // ---------- Carrying a finished result to another browser ----------
  // In-app webviews can't save files (see below), and the fix is to continue in
  // the real browser. Re-taking 65 questions there would be absurd, so the
  // finished scores travel in the URL: the target browser restores the exact
  // same result screen and downloads from there. Only the 13 averages and the
  // display name are carried — no answers, nothing sent to any server.
  const RESULT_PARAM = "r";

  function encodeResultParam(scores, name) {
    try {
      const payload = {
        n: name || "",
        d: 30,
        s: CCT_COLORS.map((c) => Math.round((scores[c.key] || 0) * 30)), // 1/3점 단위를 정확히 되살리도록
      };
      if (scores && cctPicks.rank.length) payload.t = cctPicks.rank.join(",");
      if (scores && cctPicks.comp) payload.p = cctPicks.comp;
      const json = JSON.stringify(payload);
      // btoa() is latin1-only, so UTF-8 the Korean name first.
      const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(json)));
      return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    } catch (e) {
      return null;
    }
  }

  function decodeResultParam(raw) {
    try {
      const b64 = String(raw).replace(/-/g, "+").replace(/_/g, "/");
      const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
      const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
      const payload = JSON.parse(new TextDecoder().decode(bytes));
      const validKey = (k) => CCT_COLORS.some((c) => c.key === k);
      decodedCctPicks = {
        rank: typeof payload.t === "string" && payload.t ? payload.t.split(",").filter(validKey) : [],
        comp: typeof payload.p === "string" && validKey(payload.p) ? payload.p : null,
      };
      if (!payload || !Array.isArray(payload.s) || payload.s.length !== CCT_COLORS.length) return null;

      const scores = {};
      for (let i = 0; i < CCT_COLORS.length; i++) {
        const v = Number(payload.s[i]) / (payload.d === 30 ? 30 : 10);
        if (!isFinite(v) || v < 1 || v > 5) return null;
        scores[CCT_COLORS[i].key] = v;
      }
      return { scores, name: typeof payload.n === "string" ? payload.n.slice(0, 12) : "" };
    } catch (e) {
      return null;
    }
  }

  function buildResultUrl(scores, name) {
    const token = encodeResultParam(scores, name);
    if (!token) return null;
    const base = window.location.origin + window.location.pathname;
    return `${base}?${RESULT_PARAM}=${token}`;
  }

  // Restores a result handed over from another browser. Returns true if the
  // result screen was shown, so the caller can skip the normal intro flow.
  // v3test_02 점검용: 주소에 ?debug=1 이 있으면 결과지 블록 HTML을 꺼내 볼 수 있게 (화면·기록에는 영향 없음)
  if (/[?&]debug=1/.test(window.location.search)) {
    window.__cctBlocks = (scores) => buildReportBlocks(scores, getRanked(scores), userName).map((b) => b.html);
  }

  function restoreResultFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get(RESULT_PARAM);
    if (!raw) return false;
    const restored = decodeResultParam(raw);
    if (!restored) return false;
    cctPicks = decodedCctPicks || emptyPicks();

    userName = restored.name;
    // resultLogged guard: this result was already logged to the sheet when it
    // was originally completed — restoring it must not create a duplicate row.
    resultLogged = true;
    renderResult(restored.scores);
    showScreen(screenResult);
    return true;
  }

  // ---------- In-app browser handling ----------
  // KakaoTalk / Instagram / Facebook / Line in-app webviews block file
  // downloads. jsPDF's doc.save() builds a blob and clicks a hidden
  // <a download>, which those webviews swallow WITHOUT throwing — so the
  // button appears to do nothing at all. Detect the webview up front and give
  // the user a way out instead of letting the download fail silently.
  function detectInAppBrowser() {
    const ua = navigator.userAgent || "";
    if (/KAKAOTALK/i.test(ua)) return "kakao";
    if (/Instagram/i.test(ua)) return "instagram";
    if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "facebook";
    if (/Line\//i.test(ua)) return "line";
    if (/NAVER\(inapp/i.test(ua)) return "naver";
    if (/DaumApps/i.test(ua)) return "daum";
    return null;
  }

  const isAndroid = () => /Android/i.test(navigator.userAgent || "");

  function openInExternalBrowser(targetUrl) {
    const url = targetUrl || window.location.href;
    const kind = detectInAppBrowser();
    if (kind === "kakao") {
      // KakaoTalk's documented escape hatch — works on both iOS and Android.
      window.location.href = "kakaotalk://web/openExternal?url=" + encodeURIComponent(url);
      return true;
    }
    if (isAndroid()) {
      // Android intent: hand the URL to Chrome directly.
      const bare = url.replace(/^https?:\/\//, "");
      window.location.href =
        "intent://" + bare + "#Intent;scheme=https;package=com.android.chrome;end";
      return true;
    }
    return false; // iOS outside KakaoTalk can't be forced — fall back to copy.
  }

  async function copyCurrentLink(targetUrl) {
    const url = targetUrl || window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch (e) {
      // clipboard API is unavailable in several in-app webviews
      try {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch (e2) {
        return false;
      }
    }
  }


  async function downloadPdf(scores, ranked, btn) {
    // Inside an in-app webview, saving a file is impossible no matter how the
    // bytes are produced: the webview does not save the response itself, it
    // hands the URL to the host app which re-requests it with a plain GET —
    // so a POST-only endpoint (or a blob: URL) can never be fetched. Rather
    // than fail silently, hand the finished result to the real browser and let
    // the download happen there.
    if (detectInAppBrowser()) {
      handOffToBrowser(scores, ranked);
      return;
    }

    const toast = document.getElementById("toast");
    const originalLabel = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = "PDF 생성 중…";
    toast.classList.add("show");
    try {
      const { doc, fileName } = await getPdfDoc(scores, ranked);
      doc.save(fileName);
      // ⑥ 격리해도 글자가 커지는 기기라면 다른 브라우저에서 다시 저장하도록 안내
      const bst = await getBoostStatus().catch(() => null);
      if (bst && bst.after > BOOST_LIMIT) {
        try { lastResultUrl = scores ? buildResultUrl(scores, userName) || "" : ""; } catch (e) {}
        showBoostNotice();
      }
    } catch (err) {
      console.error(err);
      alert("PDF 생성 중 문제가 발생했어요. 다시 시도해주세요.");
    } finally {
      btn.disabled = false;
      btn.innerHTML = originalLabel;
      toast.classList.remove("show");
    }
  }

  // Opens the same finished result in the device's real browser, where the
  // normal download works. The scores ride in the URL so nobody has to retake
  // the test — see encodeResultParam() above.
  function handOffToBrowser(scores, ranked) {
    const url = buildResultUrl(scores, userName);
    if (!url) {
      showBrowserHandoffDialog(url);
      return;
    }

    // Try to open the real browser silently — when it works the user just sees
    // Chrome/Safari come up with their result, and any dialog here would be
    // pure noise. The fallback below exists because "we asked the OS to open a
    // browser" is not proof that one opened (Chrome missing on Android, some
    // iOS webviews): if the page is still in the foreground a moment later,
    // nothing happened, and a dead button is exactly the silent failure this
    // whole feature was meant to remove.
    const opened = openInExternalBrowser(url);

    let settled = false;
    const cancel = () => { settled = true; };
    // Leaving for another app fires these; if they fire, the browser opened.
    document.addEventListener("visibilitychange", cancel, { once: true });
    window.addEventListener("pagehide", cancel, { once: true });
    window.addEventListener("blur", cancel, { once: true });

    setTimeout(() => {
      document.removeEventListener("visibilitychange", cancel);
      window.removeEventListener("pagehide", cancel);
      window.removeEventListener("blur", cancel);
      if (settled || document.hidden) return; // browser took over — stay quiet
      showBrowserHandoffDialog(url);
    }, opened ? 2500 : 0);
  }

  function showBrowserHandoffDialog(url) {
    let el = document.getElementById("inappHint");
    if (!el) {
      el = document.createElement("div");
      el.id = "inappHint";
      el.className = "inapp-hint";
      el.innerHTML = `
        <div class="inapp-hint-card">
          <div class="inapp-hint-title">브라우저에서 저장해주세요</div>
          <p class="inapp-hint-text">카카오톡 안에서는 파일을 저장할 수 없어요. 크롬·사파리로 <b>지금 결과 그대로</b> 넘겨드릴게요. 검사를 다시 하실 필요는 없어요.</p>
          <div class="inapp-hint-actions">
            <button type="button" class="inapp-btn" id="ihOpen">브라우저에서 결과 열기</button>
            <button type="button" class="inapp-btn inapp-btn-ghost" id="ihCopy">결과 링크 복사</button>
            <button type="button" class="inapp-btn inapp-btn-ghost" id="ihClose">닫기</button>
          </div>
        </div>`;
      document.body.appendChild(el);
      el.querySelector("#ihClose").addEventListener("click", () => el.classList.remove("is-open"));
    }
    // Carry the URL on the element so the dialog is self-describing (and the
    // hand-off is inspectable) rather than living only in a closure.
    el.dataset.resultUrl = url || "";
    const openBtn = el.querySelector("#ihOpen");
    const copyBtn = el.querySelector("#ihCopy");
    // Rebind each time so the buttons always carry the current result URL.
    openBtn.replaceWith(openBtn.cloneNode(true));
    copyBtn.replaceWith(copyBtn.cloneNode(true));
    el.querySelector("#ihOpen").addEventListener("click", () => {
      if (!openInExternalBrowser(url)) {
        el.querySelector("#ihOpen").textContent = "'결과 링크 복사'를 눌러주세요";
      }
    });
    el.querySelector("#ihCopy").addEventListener("click", async (e) => {
      const ok = await copyCurrentLink(url);
      e.target.textContent = ok ? "복사됐어요! 브라우저에 붙여넣기" : "복사 실패 — 주소창에서 복사해주세요";
      setTimeout(() => { e.target.textContent = "결과 링크 복사"; }, 5000);
    });
    el.classList.add("is-open");
  }

  function resetApp() {
    answers = [];
    cctPicks = emptyPicks();
    currentIndex = 0;
    // Drop ?r= so a reload after retaking doesn't resurrect the handed-over
    // result and drop the user straight back onto the old result screen.
    if (window.location.search) {
      history.replaceState(null, "", window.location.pathname);
    }
    showScreen(screenIntro);
  }

  // ---------- Access code + required-name gate (client-side only) ----------
  // Starting the test requires BOTH a filled-in name and the correct access code.
  let accessCodeOk = false;

  function setAccessStatus(kind, msg) {
    accessStatus.textContent = msg;
    accessStatus.className = "access-status" + (kind ? " " + kind : "");
  }

  function updateStartState() {
    const nameOk = (userNameInput.value || "").trim().length > 0;
    verified = accessCodeOk && nameOk;
    btnStart.disabled = !verified;
  }

  function checkAccessCode() {
    const value = (accessCodeInput.value || "").trim().toLowerCase();
    if (!value) {
      accessCodeOk = false;
      setAccessStatus("", "");
    } else if (value === CCT_ACCESS_CODE.toLowerCase()) {
      accessCodeOk = true;
      setAccessStatus("ok", "확인됐어요.");
    } else {
      accessCodeOk = false;
      setAccessStatus("warn", "코드를 다시 확인해주세요.");
    }
    updateStartState();
  }

  function bindAccessCode() {
    // multi_3: 입장 코드 없이 이름만 쓰면 시작
    if (!accessCodeInput) {
      accessCodeOk = true;
      userNameInput.addEventListener("input", updateStartState);
      updateStartState();
      return;
    }
    accessCodeInput.addEventListener("input", checkAccessCode);
    accessCodeInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && verified) startQuiz();
    });
    userNameInput.addEventListener("input", updateStartState);
  }

  // ---------- Bind ----------
  btnStart.addEventListener("click", startQuiz);
  userNameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && verified) startQuiz();
  });

  buildColorRing();
  if (MULTI_EDITION) {
    // 표지: 13가지 컬러 동그라미가 둥글게
    const orb = document.getElementById("miOrbit");
    if (orb) {
      const n = CCT_COLORS.length, R = 41;
      orb.innerHTML = CCT_COLORS.map((c, i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        return `<span style="left:${(50 + R * Math.cos(a)).toFixed(2)}%;top:${(50 + R * Math.sin(a)).toFixed(2)}%;background:${c.hex};animation-delay:${(i * 0.08).toFixed(2)}s"></span>`;
      }).join("") + `<b class="mi-orbit-me">나</b>`;
    }
    const mi = document.getElementById("miFaceIc");
    if (mi) mi.innerHTML = multiFace("yes");
  }
  bindAccessCode();
  restoreResultFromUrl();
  // 지난번에 보내지 못한 결과가 있으면 조용히 다시 보낸다 (2026-10-31)
  setTimeout(() => { flushOutbox().catch(() => {}); }, 4000);
})();

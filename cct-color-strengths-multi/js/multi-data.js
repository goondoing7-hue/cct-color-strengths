/* =====================================================================
   CCT 그림 컬러 강점 검사(multi) — 한국어가 아직 익숙하지 않은 학생용
   - kids-data.js · kids-jobs.js 다음에 불러옵니다. 결과 계산 규칙은 그대로입니다.
   - 문항: 컬러마다 2개(모두 26개). 청소년 버전 문항 가운데 2개를 골라 더 짧고 쉬운 말로 바꾸고,
     문항마다 장면 그림(SVG 픽토그램)을 붙였습니다. 「색 옷을 입은 친구」가 '나'입니다.
   - 답: 3단계(맞아요 5점 · 조금 그래요 3점 · 아니에요 1점) → 컬러 점수는 지금처럼 1~5점 평균.
   ===================================================================== */

// 컬러별로 쓸 문항: [청소년 문항 번호(0~2), 쉬운 문장, 장면 이름]
const MULTI_ITEMS = {
  RED: [[0, "할 일이 생기면 먼저 시작해요.", "redStart"], [1, "하고 싶은 것이 생기면 바로 해요.", "redIdea"]],
  ORANGE: [[0, "내 생각을 말로 잘 이야기해요.", "orangeTalk"], [2, "기쁜 마음도, 슬픈 마음도 말해요.", "orangeFeel"]],
  YELLOW: [[0, "새로운 것을 보면 궁금해요.", "yellowCurious"], [2, "새로운 방법으로 해 보고 싶어요.", "yellowNewWay"]],
  LIME: [[0, "친구와 함께 방법을 찾아요.", "limeTogether"], [2, "친구의 생각을 먼저 물어봐요.", "limeAsk"]],
  GREEN: [[1, "친한 친구에게도 똑같은 규칙을 지켜요.", "greenRule"], [2, "친구들이 싸우면 한쪽 편만 들지 않아요.", "greenFair"]],
  BLUE: [[0, "맡은 일은 끝까지 해요.", "blueFinish"], [1, "약속 시간을 잘 지켜요.", "blueTime"]],
  BLUE_GREEN: [[0, "화가 나도 한 번 멈추고 생각해요.", "bgCalm"], [2, "놀고 싶어도 할 일을 먼저 해요.", "bgFirst"]],
  INDIGO: [[0, "무슨 일이 생기면 ‘왜 그럴까?’ 생각해요.", "indigoWhy"], [2, "어려운 일도 하나씩 차례대로 정리해요.", "indigoSteps"]],
  PURPLE: [[1, "무엇을 고를 때 소중한 것을 먼저 생각해요.", "purpleValue"], [2, "힘든 일에서도 배운 점을 찾아요.", "purpleLearn"]],
  PINK: [[0, "친구 얼굴이 달라지면 금방 알아요.", "pinkNotice"], [1, "친구가 힘들어 보이면 먼저 다가가요.", "pinkCare"]],
  CORAL: [[1, "고마운 마음을 말이나 행동으로 표현해요.", "coralThanks"], [2, "친구와 싸워도 먼저 화해해요.", "coralMakeUp"]],
  GOLD: [[0, "무엇을 고를 때 내 생각을 믿어요.", "goldTrust"], [1, "필요할 때 내 생각을 또박또박 말해요.", "goldSpeak"]],
  TURQUOISE: [[0, "불편하면 다른 방법으로 바꿔 봐요.", "turqChange"], [2, "정답이 없는 문제도 나만의 방법으로 풀어요.", "turqCreate"]],
};


// multi_3: 영어 함께 보기 (장면 이름 → 영어 문장)
const MULTI_EN = {
  redStart: "When I have something to do, I start first.",
  redIdea: "When I want to do something, I do it right away.",
  orangeTalk: "I tell my ideas well in words.",
  orangeFeel: "I say when I feel happy and when I feel sad.",
  yellowCurious: "I am curious when I see something new.",
  yellowNewWay: "I want to try a new way.",
  limeTogether: "I find a way together with my friends.",
  limeAsk: "I ask my friends what they think first.",
  greenRule: "I follow the same rules, even with my best friend.",
  greenFair: "When friends fight, I don't take only one side.",
  blueFinish: "I finish the work I am given.",
  blueTime: "I am on time for my promises.",
  bgCalm: "Even when I am angry, I stop and think.",
  bgFirst: "I do my work first, even when I want to play.",
  indigoWhy: "When something happens, I think, \u201cWhy?\u201d",
  indigoSteps: "I sort out hard things one step at a time.",
  purpleValue: "When I choose, I think about what is important first.",
  purpleLearn: "Even in hard times, I find something to learn.",
  pinkNotice: "I quickly notice when a friend's face changes.",
  pinkCare: "When a friend looks sad, I go to them first.",
  coralThanks: "I show thanks with words or actions.",
  coralMakeUp: "After a fight, I make up with my friend first.",
  goldTrust: "When I choose, I trust my own thinking.",
  goldSpeak: "When I need to, I say my ideas clearly.",
  turqChange: "If something is not working, I try another way.",
  turqCreate: "I solve problems with no right answer in my own way.",
};
// 컬러 강점 영어 이름
const MULTI_STRENGTH_EN = {
  RED: "Starting first", ORANGE: "Saying it in words", YELLOW: "Loving new things", LIME: "Working together",
  GREEN: "Being fair", BLUE: "Finishing the job", BLUE_GREEN: "Calming my mind", INDIGO: "Thinking deeply",
  PURPLE: "Finding what matters", PINK: "Caring for others", CORAL: "Showing warm feelings", GOLD: "Believing in myself",
  TURQUOISE: "Making my own way",
};

// ---------------------------------------------------------------------
// 장면 그림 (300 × 190). 같은 화풍 · 같은 사람 모양. 색 옷 = 나
// ---------------------------------------------------------------------
const MultiPic = (() => {
  const SKINS = ["F1C7A0", "D8A275", "B27B52", "8C5A3A", "F6D7BA"];
  const HAIRS = ["2B2523", "3B2A20", "1E1B1A", "5A3A24", "2B2523"];
  const FRIEND = ["B9C3DA", "D6C6B4", "C9D8C2", "E2C6D1"];
  const INK = "3A3650";
  let seq = 0;

  // 사람: x = 발 가운데, b = 바닥 높이, o = { shirt, skin, hair, pose, face, flip, s, long }
  function person(x, b, o) {
    const s = o.s || 1, f = o.flip ? -1 : 1;
    const skin = "#" + (o.skin || SKINS[0]), hair = "#" + (o.hair || HAIRS[0]), shirt = o.shirt;
    const arms = {
      down: [[-22, -46], [22, -46]],
      up: [[-22, -46], [24, -120]],
      wave: [[-22, -46], [34, -104]],
      forward: [[-22, -46], [44, -72]],
      hold: [[12, -58], [32, -62]],
      cheer: [[-32, -114], [32, -114]],
      think: [[-22, -46], [8, -88]],
      reach: [[-22, -46], [40, -64]],
    }[o.pose || "down"];
    const arm = (sx, e) => `<path d="M${sx},-72 L${e[0]},${e[1]}" stroke="${skin}" stroke-width="8" stroke-linecap="round" fill="none"/>`;
    const face = {
      smile: `<path d="M-5,-89 q5,5 10,0" stroke="#${INK}" stroke-width="2" fill="none" stroke-linecap="round"/>`,
      big: `<path d="M-6,-90 q6,8 12,0z" fill="#${INK}"/>`,
      calm: `<path d="M-4,-88 h8" stroke="#${INK}" stroke-width="2" stroke-linecap="round"/>`,
      sad: `<path d="M-5,-86 q5,-5 10,0" stroke="#${INK}" stroke-width="2" fill="none" stroke-linecap="round"/>`,
      open: `<ellipse cx="0" cy="-88" rx="3.2" ry="3.6" fill="#${INK}"/>`,
    }[o.face || "smile"];
    const eyes = o.closed
      ? `<path d="M-8,-96 q2.5,2 5,0 M3,-96 q2.5,2 5,0" stroke="#${INK}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`
      : `<circle cx="-4.5" cy="-96" r="2" fill="#${INK}"/><circle cx="6.5" cy="-96" r="2" fill="#${INK}"/>`;
    const longHair = o.long ? `<rect x="-17" y="-100" width="7" height="22" rx="3.5" fill="${hair}"/><rect x="10" y="-100" width="7" height="22" rx="3.5" fill="${hair}"/>` : "";
    const tear = o.tear ? `<path d="M-6,-92 q-2,5 0,7 q2,-2 0,-7z" fill="#7BB3E6"/>` : "";
    return `<g transform="translate(${x},${b}) scale(${f * s},${s})">
      <ellipse cx="0" cy="2" rx="22" ry="4" fill="#000" opacity="0.07"/>
      <path d="M-7,-38 L-9,0 M7,-38 L9,0" stroke="#4A4668" stroke-width="10" stroke-linecap="round"/>
      ${arm(-15, arms[0])}
      <rect x="-18" y="-80" width="36" height="46" rx="14" fill="${shirt}"/>
      ${arm(15, arms[1])}
      ${longHair}
      <circle cx="0" cy="-96" r="16.5" fill="${skin}"/>
      <path d="M-17,-95 a17,17 0 0 1 34,0 c-8,-6 -22,-7 -34,0z" fill="${hair}"/>
      ${eyes}${face}${tear}
    </g>`;
  }
  const me = (x, b, hex, o = {}) => person(x, b, Object.assign({ shirt: "#" + hex, skin: SKINS[seq % 5], hair: HAIRS[seq % 5], long: seq % 2 === 1 }, o));
  const friend = (x, b, n, o = {}) => person(x, b, Object.assign({ shirt: "#" + FRIEND[n % 4], skin: SKINS[(seq + n + 2) % 5], hair: HAIRS[(seq + n + 1) % 5], long: (seq + n) % 2 === 0 }, o));

  // 소품
  const bubble = (x, y, w, h, inner, tx, ty) => `<g><path d="M${tx - 8},${y + h - 1} L${tx},${ty} L${tx + 8},${y + h - 1}z" fill="#fff" stroke="#DCD6EC" stroke-width="2"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="#fff" stroke="#DCD6EC" stroke-width="2"/><path d="M${tx - 6.5},${y + h - 2} h13" stroke="#fff" stroke-width="4"/>${inner}</g>`;
  const thought = (x, y, w, h, inner, tx, ty) => `<g><circle cx="${tx}" cy="${ty}" r="4" fill="#fff" stroke="#DCD6EC" stroke-width="2"/><circle cx="${tx + 8}" cy="${ty - 12}" r="6" fill="#fff" stroke="#DCD6EC" stroke-width="2"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="#fff" stroke="#DCD6EC" stroke-width="2"/>${inner}</g>`;
  const heart = (cx, cy, r, c) => `<path d="M${cx},${cy + r * 0.9} C${cx - r * 1.6},${cy - r * 0.2} ${cx - r * 0.7},${cy - r * 1.4} ${cx},${cy - r * 0.45} C${cx + r * 0.7},${cy - r * 1.4} ${cx + r * 1.6},${cy - r * 0.2} ${cx},${cy + r * 0.9}z" fill="#${c}"/>`;
  const star = (cx, cy, r, c) => { let d = ""; for (let i = 0; i < 10; i++) { const a = Math.PI / 5 * i - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; d += (i ? "L" : "M") + (cx + rr * Math.cos(a)).toFixed(1) + "," + (cy + rr * Math.sin(a)).toFixed(1); } return `<path d="${d}z" fill="#${c}" stroke-linejoin="round"/>`; };
  const txt = (x, y, t, size, c, w) => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w || 800}" fill="#${c}" text-anchor="middle" font-family="Pretendard, sans-serif">${t}</text>`;
  const check = (x, y, s, c) => `<path d="M${x - 6 * s},${y} l${5 * s},${5 * s} l${9 * s},${-11 * s}" stroke="#${c}" stroke-width="${4 * s}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  const bulb = (cx, cy, c) => `<g><circle cx="${cx}" cy="${cy}" r="15" fill="#${c}"/><rect x="${cx - 7}" y="${cy + 13}" width="14" height="9" rx="3" fill="#8A86A0"/>${[0, 1, 2, 3, 4].map((i) => { const a = Math.PI * (1.05 + i * 0.225); return `<path d="M${(cx + 21 * Math.cos(a)).toFixed(1)},${(cy + 21 * Math.sin(a)).toFixed(1)} L${(cx + 28 * Math.cos(a)).toFixed(1)},${(cy + 28 * Math.sin(a)).toFixed(1)}" stroke="#${c}" stroke-width="3.5" stroke-linecap="round"/>`; }).join("")}</g>`;
  const motion = (x, y) => `<path d="M${x},${y} h-18 M${x + 4},${y + 12} h-24 M${x},${y + 24} h-16" stroke="#C9C3DD" stroke-width="3.5" stroke-linecap="round"/>`;
  const faceIcon = (cx, cy, r, c, mood) => `<g><circle cx="${cx}" cy="${cy}" r="${r}" fill="#${c}"/><circle cx="${cx - r * 0.35}" cy="${cy - r * 0.15}" r="${r * 0.12}" fill="#${INK}"/><circle cx="${cx + r * 0.35}" cy="${cy - r * 0.15}" r="${r * 0.12}" fill="#${INK}"/>${mood === "sad" ? `<path d="M${cx - r * 0.4},${cy + r * 0.5} q${r * 0.4},${-r * 0.4} ${r * 0.8},0" stroke="#${INK}" stroke-width="2" fill="none" stroke-linecap="round"/>` : `<path d="M${cx - r * 0.4},${cy + r * 0.25} q${r * 0.4},${r * 0.4} ${r * 0.8},0" stroke="#${INK}" stroke-width="2" fill="none" stroke-linecap="round"/>`}</g>`;

  const S = {
    redStart: (h) => `${friend(55, 168, 0, { s: 0.9 })}${friend(100, 168, 1, { s: 0.9 })}${motion(150, 92)}${me(185, 168, h, { pose: "forward", face: "big" })}
      <path d="M252,168 V70" stroke="#8A86A0" stroke-width="5" stroke-linecap="round"/><path d="M254,72 L290,86 L254,100z" fill="#${h}"/>`,
    redIdea: (h) => `${bulb(95, 48, h)}<path d="M120,52 q50,-20 85,25" stroke="#${h}" stroke-width="4" fill="none" stroke-dasharray="2 9" stroke-linecap="round"/><path d="M198,66 l10,13 l-15,2z" fill="#${h}"/>
      ${motion(140, 100)}${me(175, 168, h, { pose: "forward", face: "big" })}<rect x="228" y="118" width="48" height="48" rx="10" fill="#fff" stroke="#DCD6EC" stroke-width="2"/>${check(252, 140, 1.3, h)}`,
    orangeTalk: (h) => `${me(85, 168, h, { pose: "wave", face: "open" })}${friend(225, 168, 0, { flip: true })}
      ${bubble(108, 18, 118, 54, `<path d="M126,38 h82 M126,52 h58" stroke="#${h}" stroke-width="6" stroke-linecap="round"/>`, 120, 84)}`,
    orangeFeel: (h) => `${me(85, 168, h, { pose: "forward", face: "open" })}${friend(230, 168, 1, { flip: true })}
      ${bubble(104, 16, 126, 60, `${faceIcon(140, 46, 17, "F4C542", "happy")}${faceIcon(194, 46, 17, "9CC3EA", "sad")}`, 116, 88)}`,
    yellowCurious: (h) => `${me(105, 168, h, { pose: "forward", face: "open" })}
      <g><circle cx="160" cy="96" r="15" fill="#fff" stroke="#${INK}" stroke-width="5"/><path d="M149,107 l-11,11" stroke="#${INK}" stroke-width="6" stroke-linecap="round"/></g>
      <rect x="200" y="110" width="66" height="56" rx="8" fill="#${h}"/><rect x="196" y="100" width="74" height="16" rx="6" fill="#${h}" opacity="0.85"/><rect x="228" y="100" width="10" height="66" fill="#fff" opacity="0.6"/>
      ${txt(233, 84, "?", 40, h)}`,
    yellowNewWay: (h) => `${me(70, 168, h, { pose: "reach", face: "smile" })}
      <path d="M110,160 H250" stroke="#D7D2E3" stroke-width="12" stroke-linecap="round"/><rect x="246" y="140" width="34" height="34" rx="6" fill="#C7C2D6"/>
      <path d="M110,150 C170,140 170,70 230,62" stroke="#${h}" stroke-width="10" fill="none" stroke-linecap="round" stroke-dasharray="1 16"/>${star(252, 58, 22, h)}`,
    limeTogether: (h) => `${friend(60, 168, 0)}${me(150, 168, h, { pose: "cheer", face: "big" })}${friend(240, 168, 1, { flip: true })}
      <g transform="translate(122,22)"><rect x="0" y="0" width="28" height="28" rx="6" fill="#${h}"/><circle cx="28" cy="14" r="7" fill="#${h}"/><rect x="34" y="0" width="28" height="28" rx="6" fill="#C7C2D6"/></g>`,
    limeAsk: (h) => `${me(80, 168, h, { pose: "forward", face: "open" })}${friend(195, 168, 0, { flip: true })}${friend(255, 168, 1, { flip: true, s: 0.92 })}
      ${bubble(96, 22, 56, 50, txt(124, 58, "?", 34, h), 106, 82)}
      ${thought(176, 8, 44, 30, `<circle cx="190" cy="23" r="3" fill="#B7B1CC"/><circle cx="198" cy="23" r="3" fill="#B7B1CC"/><circle cx="206" cy="23" r="3" fill="#B7B1CC"/>`, 196, 50)}
      ${thought(234, 14, 44, 30, `<circle cx="248" cy="29" r="3" fill="#B7B1CC"/><circle cx="256" cy="29" r="3" fill="#B7B1CC"/><circle cx="264" cy="29" r="3" fill="#B7B1CC"/>`, 254, 58)}`,
    greenRule: (h) => `${friend(55, 168, 0)}${me(150, 168, h, { pose: "hold", face: "smile" })}${friend(245, 168, 1, { flip: true })}
      <rect x="160" y="82" width="40" height="30" rx="5" fill="#fff" stroke="#${h}" stroke-width="3"/><path d="M168,93 h24 M168,102 h16" stroke="#${h}" stroke-width="3" stroke-linecap="round"/>
      ${star(55, 34, 13, h)}${txt(150, 46, "=", 38, h)}${star(245, 34, 13, h)}`,
    greenFair: (h) => `${friend(55, 168, 0, { face: "sad" })}${me(150, 168, h, { pose: "down", face: "calm" })}${friend(245, 168, 1, { flip: true, face: "sad" })}
      <g><path d="M150,22 V46" stroke="#${h}" stroke-width="4"/><path d="M106,26 H194" stroke="#${h}" stroke-width="5" stroke-linecap="round"/>
      <path d="M106,26 l-12,20 h24z M194,26 l-12,20 h24z" fill="#${h}" opacity="0.85"/><circle cx="150" cy="22" r="5" fill="#${h}"/></g>
      <path d="M88,74 l6,-8 l4,8 l6,-8" stroke="#E07B6B" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M200,74 l6,-8 l4,8 l6,-8" stroke="#E07B6B" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    blueFinish: (h) => `${me(105, 168, h, { pose: "up", face: "big" })}${star(150, 34, 14, "F4C542")}
      <rect x="190" y="40" width="88" height="124" rx="12" fill="#fff" stroke="#DCD6EC" stroke-width="2"/>
      ${[0, 1, 2].map((i) => `<rect x="202" y="${56 + i * 34}" width="20" height="20" rx="5" fill="#${h}"/>${check(212, 65 + i * 34, 0.75, "FFFFFF")}<path d="M232,${66 + i * 34} h34" stroke="#D7D2E3" stroke-width="6" stroke-linecap="round"/>`).join("")}`,
    blueTime: (h) => `${me(100, 168, h, { pose: "wave", face: "big" })}
      <circle cx="215" cy="80" r="44" fill="#fff" stroke="#${h}" stroke-width="7"/><path d="M215,80 V52 M215,80 L236,92" stroke="#${INK}" stroke-width="5" stroke-linecap="round"/><circle cx="215" cy="80" r="4" fill="#${INK}"/>
      <circle cx="258" cy="128" r="17" fill="#${h}"/>${check(258, 128, 1, "FFFFFF")}`,
    bgCalm: (h) => `<path d="M48,50 l10,-14 l6,12 l12,-16 l4,16 l12,-10 l-4,18 l14,2 l-14,10 l8,12 l-16,-4 l-6,14 l-6,-14 l-14,4 l6,-12 l-12,-6 l14,-4z" fill="#E86B5A" opacity="0.8"/>
      <path d="M100,62 q12,6 26,4" stroke="#C9C3DD" stroke-width="3" fill="none" stroke-dasharray="2 7" stroke-linecap="round"/>
      ${me(165, 168, h, { pose: "down", face: "calm", closed: true })}
      <path d="M200,70 q14,10 0,20 M212,62 q22,18 0,36 M224,54 q30,26 0,52" stroke="#${h}" stroke-width="4" fill="none" stroke-linecap="round"/>
      <g transform="translate(232,128)"><circle r="20" fill="#${h}"/><rect x="-8" y="-9" width="5" height="18" rx="2" fill="#fff"/><rect x="3" y="-9" width="5" height="18" rx="2" fill="#fff"/></g>`,
    bgFirst: (h) => `<g opacity="0.55"><rect x="36" y="86" width="64" height="38" rx="19" fill="#B7B1CC"/><circle cx="54" cy="105" r="6" fill="#fff"/><circle cx="84" cy="100" r="4" fill="#fff"/><circle cx="92" cy="110" r="4" fill="#fff"/></g>
      ${txt(68, 74, "나중에", 13, "8A86A0", 700)}
      ${me(160, 168, h, { pose: "reach", face: "smile" })}
      <g transform="translate(206,82)"><rect width="66" height="50" rx="6" fill="#${h}"/><rect x="31" width="4" height="50" fill="#fff" opacity="0.7"/><path d="M8,14 h18 M8,24 h14 M40,14 h18 M40,24 h14" stroke="#fff" stroke-width="3" stroke-linecap="round"/></g>
      ${txt(239, 70, "먼저", 13, h, 800)}`,
    indigoWhy: (h) => `${me(95, 168, h, { pose: "think", face: "calm" })}
      ${thought(140, 16, 140, 70, `${txt(184, 66, "?", 46, h)}<g transform="translate(236,51)">${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="-4" y="-22" width="8" height="10" rx="2" fill="#${h}" transform="rotate(${i * 60})"/>`).join("")}<circle r="15" fill="#${h}"/><circle r="6" fill="#fff"/></g>`, 128, 96)}`,
    indigoSteps: (h) => `${me(80, 168, h, { pose: "forward", face: "smile" })}
      ${[0, 1, 2].map((i) => `<rect x="${150 + i * 44}" y="${126 - i * 30}" width="38" height="${40 + i * 30}" rx="8" fill="#${h}" opacity="${0.5 + i * 0.25}"/>${txt(169 + i * 44, 152 - i * 30, String(i + 1), 20, "FFFFFF")}`).join("")}
      ${star(257, 70, 14, "F4C542")}`,
    purpleValue: (h) => `<g opacity="0.6">${[0, 1, 2].map((i) => `<ellipse cx="62" cy="${150 - i * 11}" rx="22" ry="7" fill="#E4C76E" stroke="#C9A947" stroke-width="2"/>`).join("")}</g>
      ${me(150, 168, h, { pose: "reach", face: "smile" })}${heart(240, 96, 30, h)}${star(274, 56, 9, "F4C542")}`,
    purpleLearn: (h) => `<g><ellipse cx="72" cy="46" rx="34" ry="20" fill="#B9B5C8"/><ellipse cx="50" cy="52" rx="20" ry="14" fill="#B9B5C8"/><ellipse cx="96" cy="54" rx="20" ry="13" fill="#B9B5C8"/>
      ${[0, 1, 2].map((i) => `<path d="M${54 + i * 18},76 l-4,10" stroke="#8FB5DE" stroke-width="3" stroke-linecap="round"/>`).join("")}</g>
      <path d="M110,82 q30,-10 50,10" stroke="#C9C3DD" stroke-width="3" fill="none" stroke-dasharray="2 7" stroke-linecap="round"/>
      ${me(170, 168, h, { pose: "up", face: "big" })}${bulb(238, 54, h)}`,
    pinkNotice: (h) => `${me(95, 168, h, { pose: "down", face: "open" })}${txt(95, 50, "!", 34, h)}${friend(215, 168, 0, { flip: true, face: "sad", tear: true })}
      <path d="M128,82 q40,-16 60,-4" stroke="#${h}" stroke-width="3" fill="none" stroke-dasharray="2 7" stroke-linecap="round"/>`,
    pinkCare: (h) => `${me(130, 168, h, { pose: "forward", face: "smile" })}${friend(200, 168, 1, { flip: true, face: "sad" })}${heart(168, 40, 14, h)}`,
    coralThanks: (h) => `${me(100, 168, h, { pose: "forward", face: "big" })}
      <g transform="translate(140,70) rotate(-8)"><rect width="46" height="36" rx="5" fill="#fff" stroke="#${h}" stroke-width="3"/>${heart(23, 18, 10, h)}</g>
      ${friend(230, 168, 0, { flip: true, face: "big" })}${heart(200, 40, 8, h)}${heart(222, 26, 6, h)}`,
    coralMakeUp: (h) => `${me(118, 168, h, { pose: "forward", face: "smile" })}${friend(196, 168, 1, { flip: true, pose: "forward", face: "smile" })}
      ${heart(157, 42, 18, h)}<path d="M108,46 l8,-8 M104,58 l10,-2" stroke="#C9C3DD" stroke-width="3" stroke-linecap="round"/>`,
    goldTrust: (h) => `${me(150, 168, h, { pose: "cheer", face: "big" })}${star(150, 36, 22, h)}${star(98, 52, 8, "F4C542")}${star(204, 56, 8, "F4C542")}
      <g opacity="0.5"><rect x="30" y="112" width="40" height="54" rx="6" fill="#C7C2D6"/><rect x="232" y="112" width="40" height="54" rx="6" fill="#C7C2D6"/></g>`,
    goldSpeak: (h) => `${me(95, 168, h, { pose: "up", face: "open" })}${bubble(124, 26, 54, 48, txt(151, 62, "!", 34, h), 134, 84)}
      ${friend(215, 168, 0, { flip: true, s: 0.85 })}${friend(262, 168, 1, { flip: true, s: 0.85 })}`,
    turqChange: (h) => `${me(70, 168, h, { pose: "reach", face: "smile" })}
      <rect x="160" y="104" width="30" height="64" rx="5" fill="#B9B5C8"/><path d="M165,120 h20 M165,138 h20 M165,156 h20" stroke="#A39EB6" stroke-width="2"/>
      <path d="M110,140 C130,40 220,40 250,130" stroke="#${h}" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M240,124 l12,14 l4,-18z" fill="#${h}"/>`,
    turqCreate: (h) => `${me(95, 168, h, { pose: "forward", face: "smile" })}
      <path d="M196,168 L214,76 M262,168 L244,76" stroke="#8A86A0" stroke-width="5" stroke-linecap="round"/>
      <rect x="180" y="40" width="98" height="84" rx="6" fill="#fff" stroke="#DCD6EC" stroke-width="2"/>
      <circle cx="208" cy="70" r="14" fill="#${h}"/><path d="M228,104 l20,-34 l20,34z" fill="#F4C542"/><rect x="196" y="92" width="22" height="22" rx="4" fill="#ED7D6B" transform="rotate(15 207 103)"/>`,
  };

  function draw(scene, hex, idx) {
    seq = idx || 0;
    const body = (S[scene] || (() => ""))(hex);
    return `<svg viewBox="0 0 300 190" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true">
      <rect x="0" y="0" width="300" height="190" rx="22" fill="#${hex}" opacity="0.10"/>
      <path d="M18,168 H282" stroke="#${hex}" stroke-opacity="0.18" stroke-width="3" stroke-linecap="round"/>
      ${body}</svg>`;
  }
  return { draw };
})();

// ---- 26문항 만들기 + 3단계 답 ----
(function applyMulti() {
  const picked = [];
  let n = 0;
  CCT_COLORS.forEach((c) => {
    const own = (window.CCT_QUESTIONS_SHORT || []).filter((q) => q.color === c.key); // 청소년 버전 3문항
    (MULTI_ITEMS[c.key] || []).forEach(([i, text, scene]) => {
      const q = own[i];
      if (!q) return;
      q.textTeen = q.text;
      q.text = text;
      q.en = MULTI_EN[scene] || "";
      // multi_2: AI 일러스트(img/q/장면이름.jpg). 그림 파일이 없으면 예전 기호 그림으로.
      const svg = MultiPic.draw(scene, c.hex.replace("#", ""), n++);
      q.pic = `<img class="mq-img" src="img/q/${scene}.jpg" alt="" loading="eager" decoding="async" onerror="this.outerHTML=this.dataset.fb" data-fb='${svg.replace(/'/g, "&#39;").replace(/\n\s*/g, " ")}'>`;
      if (!window.MULTI_TIE) window.MULTI_TIE = {};
      if (!window.MULTI_TIE[c.key]) window.MULTI_TIE[c.key] = { text, en: q.en, pic: q.pic }; // 동점일 때 보여 줄 그림
      picked.push(q);
    });
  });
  window.CCT_QUESTIONS_SHORT = picked;
  // 문항 그림 미리 받아 두기 (문항이 바뀔 때 기다리지 않게)
  try { picked.forEach((q) => { const m = /src="([^"]+)"/.exec(q.pic || ""); if (m) { const im = new Image(); im.src = m[1]; } }); } catch (e) {}
  // 3단계 답 (점수 5 · 3 · 1)
  CCT_SCALE.length = 0;
  CCT_SCALE.push(
    { value: 5, label: "맞아요", en: "Yes", face: "yes" },
    { value: 3, label: "조금 그래요", en: "A little", face: "mid" },
    { value: 1, label: "아니에요", en: "No", face: "no" },
  );
})();

(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const TILE_COUNT = 34;
  const ALL_TILE_COUNT = 42;

  const VIEW_W = 60;
  const VIEW_H = 80;

  const CJK_FONT =
    "'PingFang TC', 'Hiragino Sans', 'Microsoft JhengHei', 'Microsoft YaHei', 'Noto Sans CJK TC', 'Noto Sans CJK SC', 'Source Han Sans TC', sans-serif";
  const LABEL_FONT =
    "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

  const COLORS = Object.freeze({
    ivory: '#faf7ef',
    ivoryEdge: '#e6decb',
    ivoryShade: '#efe8d7',
    sheen: '#ffffff',
    cornerLabel: '#767064',
    black: '#181c20',
    red: '#c2272d',
    redDark: '#8f1b20',
    green: '#157a4a',
    greenDark: '#0e5734',
    indigo: '#1e3a6e',
    windSlate: '#1d2f52',
    blue: '#2255a4',
    silver: '#94a3b8',
    gold: '#c8962e',
    jadeOuter: '#0f4431',
    jadeBase: '#155c42',
    jadePanel: '#1d7553',
    jadeLine: '#3da076',
    jadeTint: '#8fd1b4',
    flowerInk: '#b91c3a',
    flowerRose: '#d94862',
    flowerTint: '#fceef1',
    flowerRing: '#e5a3b0',
    seasonSpring: '#157a4a',
    seasonSpringTint: '#eaf6f0',
    seasonSpringRing: '#8fc9ac',
    seasonSummer: '#b85c14',
    seasonSummerTint: '#fbf1e4',
    seasonSummerRing: '#e3b98a',
    seasonAutumn: '#9a6312',
    seasonAutumnTint: '#faf2e1',
    seasonAutumnRing: '#dec18c',
    seasonWinter: '#1e4682',
    seasonWinterTint: '#ebf1fa',
    seasonWinterRing: '#9cb7de',
  });

  const WAN_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const WIND_CHARS = ['東', '南', '西', '北'];
  const DRAGON_CHARS = ['中', '發', '白'];
  const FLOWER_CHARS = ['梅', '蘭', '菊', '竹'];
  const SEASON_CHARS = ['春', '夏', '秋', '冬'];

  const TILE_LABELS = Object.freeze([
    '1W', '2W', '3W', '4W', '5W', '6W', '7W', '8W', '9W',
    '1P', '2P', '3P', '4P', '5P', '6P', '7P', '8P', '9P',
    '1S', '2S', '3S', '4S', '5S', '6S', '7S', '8S', '9S',
    'E', 'S', 'W', 'N',
    'C', 'F', 'B',
    'F1', 'F2', 'F3', 'F4',
    'S1', 'S2', 'S3', 'S4',
  ]);

  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        node.setAttribute(key, String(value));
      }
    }
    return node;
  }

  function createBaseSvg() {
    return svgEl('svg', {
      viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
      width: '100%',
      height: '100%',
      class: 'mj-tile-svg',
      'aria-hidden': 'true',
      focusable: 'false',
    });
  }

  function drawTileFaceBase(svg, label) {
    svg.appendChild(
      svgEl('rect', {
        x: 0.75,
        y: 0.75,
        width: VIEW_W - 1.5,
        height: VIEW_H - 1.5,
        rx: 5,
        fill: COLORS.ivory,
        stroke: COLORS.ivoryEdge,
        'stroke-width': 1,
      })
    );

    svg.appendChild(
      svgEl('rect', {
        x: 2.5,
        y: 2.5,
        width: VIEW_W - 5,
        height: VIEW_H - 5,
        rx: 3.5,
        fill: 'none',
        stroke: COLORS.sheen,
        'stroke-width': 1,
        opacity: 0.75,
      })
    );

    svg.appendChild(
      svgEl('rect', {
        x: 2,
        y: VIEW_H - 4.5,
        width: VIEW_W - 4,
        height: 2.8,
        rx: 1.4,
        fill: COLORS.ivoryShade,
        opacity: 0.85,
      })
    );

    if (label) {
      const text = svgEl('text', {
        x: 4.8,
        y: 10.6,
        fill: COLORS.cornerLabel,
        'font-family': LABEL_FONT,
        'font-size': 8.5,
        'font-weight': 700,
        'letter-spacing': -0.2,
        'text-anchor': 'start',
        opacity: 0.84,
      });
      text.textContent = label;
      svg.appendChild(text);
    }
  }

  function addCjkText(svg, ch, cx, cy, fontSize, fill, weight) {
    const text = svgEl('text', {
      x: cx,
      y: (cy + fontSize * 0.35).toFixed(2),
      fill,
      'font-family': CJK_FONT,
      'font-size': fontSize,
      'font-weight': weight || 700,
      'text-anchor': 'middle',
    });
    text.textContent = ch;
    svg.appendChild(text);
  }

  function drawWan(svg, value) {
    const numeral = WAN_NUMERALS[value - 1];
    const numSize = value === 1 ? 28 : 26;
    addCjkText(svg, numeral, 30, 29, numSize, COLORS.black, 700);
    addCjkText(svg, '萬', 30, 58, 26, COLORS.red, 700);
  }

  function drawDotPip(svg, cx, cy, r, color) {
    const g = svgEl('g');

    g.appendChild(svgEl('circle', { cx, cy, r, fill: color }));
    g.appendChild(svgEl('circle', { cx, cy, r: (r * 0.72).toFixed(2), fill: COLORS.ivory }));
    g.appendChild(svgEl('circle', { cx, cy, r: (r * 0.56).toFixed(2), fill: color }));

    if (r >= 6.8) {
      const notchDist = r * 0.85;
      const notchR = Math.max(0.75, r * 0.085);
      for (let i = 0; i < 4; i++) {
        const angle = (Math.PI / 4) + (i * Math.PI) / 2;
        g.appendChild(
          svgEl('circle', {
            cx: (cx + Math.cos(angle) * notchDist).toFixed(2),
            cy: (cy + Math.sin(angle) * notchDist).toFixed(2),
            r: notchR.toFixed(2),
            fill: COLORS.ivory,
          })
        );
      }
    }

    g.appendChild(svgEl('circle', { cx, cy, r: (r * 0.21).toFixed(2), fill: COLORS.ivory }));
    svg.appendChild(g);
  }

  function drawOneTong(svg) {
    const cx = 30;
    const cy = 44.5;
    const g = svgEl('g');

    g.appendChild(svgEl('circle', { cx, cy, r: 20, fill: COLORS.indigo }));
    g.appendChild(svgEl('circle', { cx, cy, r: 14.1, fill: COLORS.ivory }));
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI) / 6;
      g.appendChild(
        svgEl('circle', {
          cx: (cx + Math.cos(angle) * 17.05).toFixed(2),
          cy: (cy + Math.sin(angle) * 17.05).toFixed(2),
          r: 1.55,
          fill: COLORS.ivory,
        })
      );
    }

    g.appendChild(svgEl('circle', { cx, cy, r: 12.2, fill: COLORS.green }));
    g.appendChild(svgEl('circle', { cx, cy, r: 8.6, fill: COLORS.ivory }));
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      g.appendChild(
        svgEl('circle', {
          cx: (cx + Math.cos(angle) * 10.4).toFixed(2),
          cy: (cy + Math.sin(angle) * 10.4).toFixed(2),
          r: 0.95,
          fill: COLORS.ivory,
        })
      );
    }

    g.appendChild(svgEl('circle', { cx, cy, r: 6.9, fill: COLORS.red }));
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3;
      g.appendChild(
        svgEl('circle', {
          cx: (cx + Math.cos(angle) * 4.45).toFixed(2),
          cy: (cy + Math.sin(angle) * 4.45).toFixed(2),
          r: 1.05,
          fill: COLORS.ivory,
          opacity: 0.92,
        })
      );
    }
    g.appendChild(svgEl('circle', { cx, cy, r: 2.0, fill: COLORS.gold }));
    g.appendChild(svgEl('circle', { cx, cy, r: 0.95, fill: COLORS.ivory }));

    svg.appendChild(g);
  }

  function drawTong(svg, value) {
    if (value === 1) {
      drawOneTong(svg);
      return;
    }

    const layouts = {
      2: {
        r: 10.5,
        pips: [
          [30, 30.5, COLORS.green],
          [30, 57.5, COLORS.indigo],
        ],
      },
      3: {
        r: 8.4,
        pips: [
          [16.5, 24.5, COLORS.indigo],
          [30, 44, COLORS.red],
          [43.5, 63.5, COLORS.green],
        ],
      },
      4: {
        r: 8.5,
        pips: [
          [19, 30, COLORS.indigo],
          [41, 30, COLORS.green],
          [19, 58, COLORS.green],
          [41, 58, COLORS.indigo],
        ],
      },
      5: {
        r: 7.7,
        pips: [
          [17.5, 27, COLORS.indigo],
          [42.5, 27, COLORS.green],
          [30, 44, COLORS.red],
          [17.5, 61, COLORS.green],
          [42.5, 61, COLORS.indigo],
        ],
      },
      6: {
        r: 7.4,
        pips: [
          [19.5, 24.5, COLORS.green],
          [40.5, 24.5, COLORS.green],
          [19.5, 44.5, COLORS.red],
          [40.5, 44.5, COLORS.red],
          [19.5, 62.5, COLORS.red],
          [40.5, 62.5, COLORS.red],
        ],
      },
      7: {
        r: 6.4,
        pips: [
          [16.5, 21, COLORS.green],
          [30, 26, COLORS.green],
          [43.5, 31, COLORS.green],
          [20, 47.5, COLORS.red],
          [40, 47.5, COLORS.red],
          [20, 63.5, COLORS.red],
          [40, 63.5, COLORS.red],
        ],
      },
      8: {
        r: 6.1,
        pips: [
          [19.5, 21, COLORS.indigo],
          [40.5, 21, COLORS.indigo],
          [19.5, 36, COLORS.indigo],
          [40.5, 36, COLORS.indigo],
          [19.5, 51, COLORS.indigo],
          [40.5, 51, COLORS.indigo],
          [19.5, 66, COLORS.indigo],
          [40.5, 66, COLORS.indigo],
        ],
      },
      9: {
        r: 6.3,
        pips: [
          [14.5, 26, COLORS.green],
          [30, 26, COLORS.green],
          [45.5, 26, COLORS.green],
          [14.5, 44, COLORS.red],
          [30, 44, COLORS.red],
          [45.5, 44, COLORS.red],
          [14.5, 62, COLORS.indigo],
          [30, 62, COLORS.indigo],
          [45.5, 62, COLORS.indigo],
        ],
      },
    };

    const spec = layouts[value];
    for (const [cx, cy, color] of spec.pips) {
      drawDotPip(svg, cx, cy, spec.r, color);
    }
  }

  function drawBambooStalk(svg, cx, cy, w, h, color, angleDeg) {
    const hw = w / 2;
    const hh = h / 2;
    const pinch = hw * 0.68;
    const bulb = hw * 1.06;
    const nodeY = hh * 0.56;
    const g = svgEl('g', {
      transform: angleDeg
        ? `translate(${cx} ${cy}) rotate(${angleDeg})`
        : `translate(${cx} ${cy})`,
    });

    const d = [
      `M ${(-hw * 0.72).toFixed(2)} ${(-hh).toFixed(2)}`,
      `Q 0 ${(-hh - 1.2).toFixed(2)} ${(hw * 0.72).toFixed(2)} ${(-hh).toFixed(2)}`,
      `Q ${bulb.toFixed(2)} ${(-nodeY).toFixed(2)} ${(pinch * 1.05).toFixed(2)} ${(-hh * 0.22).toFixed(2)}`,
      `Q ${(bulb * 1.04).toFixed(2)} 0 ${(pinch * 1.05).toFixed(2)} ${(hh * 0.22).toFixed(2)}`,
      `Q ${bulb.toFixed(2)} ${nodeY.toFixed(2)} ${(hw * 0.72).toFixed(2)} ${hh.toFixed(2)}`,
      `Q 0 ${(hh + 1.2).toFixed(2)} ${(-hw * 0.72).toFixed(2)} ${hh.toFixed(2)}`,
      `Q ${(-bulb).toFixed(2)} ${nodeY.toFixed(2)} ${(-pinch * 1.05).toFixed(2)} ${(hh * 0.22).toFixed(2)}`,
      `Q ${(-bulb * 1.04).toFixed(2)} 0 ${(-pinch * 1.05).toFixed(2)} ${(-hh * 0.22).toFixed(2)}`,
      `Q ${(-bulb).toFixed(2)} ${(-nodeY).toFixed(2)} ${(-hw * 0.72).toFixed(2)} ${(-hh).toFixed(2)}`,
      'Z',
    ].join(' ');

    g.appendChild(svgEl('path', { d, fill: color }));

    // Subtle ivory central stem line
    g.appendChild(
      svgEl('line', {
        x1: 0,
        y1: (-hh * 0.72).toFixed(2),
        x2: 0,
        y2: (hh * 0.72).toFixed(2),
        stroke: COLORS.ivory,
        'stroke-width': Math.max(0.85, w * 0.14).toFixed(2),
        'stroke-linecap': 'round',
        opacity: 0.85,
      })
    );

    // Three bamboo node collars (top, center, bottom)
    const ringH = Math.max(1.0, w * 0.16);
    const ringW = pinch * 1.92;
    for (const ry of [-nodeY, 0, nodeY]) {
      g.appendChild(
        svgEl('rect', {
          x: (-ringW / 2).toFixed(2),
          y: (ry - ringH / 2).toFixed(2),
          width: ringW.toFixed(2),
          height: ringH.toFixed(2),
          rx: (ringH / 2).toFixed(2),
          fill: COLORS.ivory,
          opacity: 0.92,
        })
      );
    }

    svg.appendChild(g);
  }

  function drawOneSuo(svg) {
    const g = svgEl('g');

    // Perched bamboo twig beneath the sparrow
    g.appendChild(
      svgEl('path', {
        d: 'M 10 66 Q 29 61 50 64.5',
        fill: 'none',
        stroke: COLORS.greenDark,
        'stroke-width': 2.6,
        'stroke-linecap': 'round',
      })
    );
    g.appendChild(
      svgEl('path', {
        d: 'M 15 65 Q 10 60 11 55.5 Q 16 59 17.5 64 Z',
        fill: COLORS.green,
      })
    );
    g.appendChild(
      svgEl('path', {
        d: 'M 43 64 Q 47 59 50.5 58 Q 49 62.5 45 64.5 Z',
        fill: COLORS.green,
      })
    );

    // Fanned tail feathers (emerald outer plumes + crimson center plume)
    g.appendChild(
      svgEl('path', {
        d: 'M 33 49 Q 44 50 49.5 60 Q 41 58 32 52 Z',
        fill: COLORS.green,
      })
    );
    g.appendChild(
      svgEl('path', {
        d: 'M 33 47 Q 45 45 50.5 52 Q 42 52 32.5 50 Z',
        fill: COLORS.red,
      })
    );
    g.appendChild(
      svgEl('path', {
        d: 'M 33 45 Q 43 41 48 45 Q 41 47 33 48 Z',
        fill: COLORS.greenDark,
      })
    );

    // Two slender legs gripping the twig
    g.appendChild(
      svgEl('path', {
        d: 'M 24.5 54 L 22.5 63.5 M 29.5 54 L 29.5 62.8',
        fill: 'none',
        stroke: COLORS.redDark,
        'stroke-width': 2.1,
        'stroke-linecap': 'round',
      })
    );
    g.appendChild(
      svgEl('path', {
        d: 'M 20.5 63.8 L 24.5 63.2 M 27.5 63 L 31.8 62.6',
        fill: 'none',
        stroke: COLORS.gold,
        'stroke-width': 1.6,
        'stroke-linecap': 'round',
      })
    );

    // Crimson crest plumes on head
    g.appendChild(
      svgEl('path', {
        d: 'M 24.5 23.5 Q 29 16 35 17.5 Q 31.5 22 28.5 25 Z',
        fill: COLORS.red,
      })
    );
    g.appendChild(
      svgEl('path', {
        d: 'M 26 25 Q 32.5 20.5 37.5 23.5 Q 33 26.5 29 27.5 Z',
        fill: COLORS.green,
      })
    );

    // Sparrow torso & head silhouette
    g.appendChild(
      svgEl('path', {
        d: 'M 17 29.5 C 16.5 22 25 20 29 24.5 C 31.5 27.5 30.5 32.5 33 36.5 C 37 42.5 36.5 52 29.5 55 C 22 58 15.5 52.5 16.5 44 C 17 39.5 21 36.5 20 33.5 C 19.2 31.5 17.2 31 17 29.5 Z',
        fill: COLORS.green,
      })
    );

    // Soft ivory breast patch
    g.appendChild(
      svgEl('path', {
        d: 'M 20.5 35 C 17.2 40.5 17.8 49.5 23.5 52.8 C 21.5 47.5 22 40.5 24 36 Z',
        fill: COLORS.ivory,
        opacity: 0.9,
      })
    );

    // Crimson & dark emerald folded wing
    g.appendChild(
      svgEl('path', {
        d: 'M 24 37.5 C 31.5 34.5 36.5 41 34.5 48 C 30.5 49 25 45.5 24 37.5 Z',
        fill: COLORS.red,
      })
    );
    g.appendChild(
      svgEl('path', {
        d: 'M 26.5 40.5 C 31.5 39 34 42.5 33 46.5 C 29.5 46.5 27 44 26.5 40.5 Z',
        fill: COLORS.greenDark,
      })
    );
    g.appendChild(
      svgEl('path', {
        d: 'M 26 42.2 Q 30.2 42.5 32.5 45',
        fill: 'none',
        stroke: COLORS.ivory,
        'stroke-width': 0.9,
        'stroke-linecap': 'round',
        opacity: 0.85,
      })
    );

    // Beak pointing left
    g.appendChild(
      svgEl('path', {
        d: 'M 17.8 27.6 L 10.6 30.6 L 18.2 32.2 Z',
        fill: COLORS.gold,
      })
    );

    // Eye (ivory ring + dark indigo pupil + specular highlight)
    g.appendChild(svgEl('circle', { cx: 22.8, cy: 27.4, r: 2.35, fill: COLORS.ivory }));
    g.appendChild(svgEl('circle', { cx: 22.3, cy: 27.4, r: 1.35, fill: COLORS.indigo }));
    g.appendChild(svgEl('circle', { cx: 21.9, cy: 26.9, r: 0.45, fill: COLORS.sheen }));

    // Collar ribbon accent
    g.appendChild(
      svgEl('path', {
        d: 'M 19.6 33.4 Q 24.8 35.6 29.6 32.6',
        fill: 'none',
        stroke: COLORS.red,
        'stroke-width': 1.6,
        'stroke-linecap': 'round',
      })
    );

    svg.appendChild(g);
  }

  function drawSuo(svg, value) {
    if (value === 1) {
      drawOneSuo(svg);
      return;
    }

    const layouts = {
      2: {
        w: 8.4,
        h: 22,
        stalks: [
          [30, 31, COLORS.green, 0],
          [30, 57, COLORS.green, 0],
        ],
      },
      3: {
        w: 8.2,
        h: 21.5,
        stalks: [
          [30, 31, COLORS.green, 0],
          [20, 57, COLORS.green, 0],
          [40, 57, COLORS.green, 0],
        ],
      },
      4: {
        w: 8.2,
        h: 22,
        stalks: [
          [20, 30.5, COLORS.green, 0],
          [40, 30.5, COLORS.green, 0],
          [20, 57.5, COLORS.green, 0],
          [40, 57.5, COLORS.green, 0],
        ],
      },
      5: {
        w: 7.6,
        h: 19.5,
        stalks: [
          [16.5, 29, COLORS.green, 0],
          [43.5, 29, COLORS.green, 0],
          [30, 44, COLORS.red, 0],
          [16.5, 59, COLORS.green, 0],
          [43.5, 59, COLORS.green, 0],
        ],
      },
      6: {
        w: 7.8,
        h: 22,
        stalks: [
          [16.5, 30.5, COLORS.green, 0],
          [30, 30.5, COLORS.green, 0],
          [43.5, 30.5, COLORS.green, 0],
          [16.5, 57.5, COLORS.green, 0],
          [30, 57.5, COLORS.green, 0],
          [43.5, 57.5, COLORS.green, 0],
        ],
      },
      7: {
        w: 7.4,
        h: 17.2,
        stalks: [
          [30, 23.5, COLORS.red, 0],
          [16, 43, COLORS.green, 0],
          [30, 43, COLORS.green, 0],
          [44, 43, COLORS.green, 0],
          [16, 63, COLORS.green, 0],
          [30, 63, COLORS.green, 0],
          [44, 63, COLORS.green, 0],
        ],
      },
      8: {
        w: 5.8,
        h: 17.5,
        stalks: [
          [11.5, 30.5, COLORS.green, 0],
          [22, 30.5, COLORS.green, 24],
          [38, 30.5, COLORS.green, -24],
          [48.5, 30.5, COLORS.green, 0],
          [11.5, 57.5, COLORS.green, 0],
          [22, 57.5, COLORS.green, -24],
          [38, 57.5, COLORS.green, 24],
          [48.5, 57.5, COLORS.green, 0],
        ],
      },
      9: {
        w: 6.8,
        h: 16.5,
        stalks: [
          [16, 24, COLORS.green, 0],
          [30, 24, COLORS.red, 0],
          [44, 24, COLORS.indigo, 0],
          [16, 44, COLORS.green, 0],
          [30, 44, COLORS.red, 0],
          [44, 44, COLORS.indigo, 0],
          [16, 64, COLORS.green, 0],
          [30, 64, COLORS.red, 0],
          [44, 64, COLORS.indigo, 0],
        ],
      },
    };

    const spec = layouts[value];
    for (const [cx, cy, color, angle] of spec.stalks) {
      drawBambooStalk(svg, cx, cy, spec.w, spec.h, color, angle);
    }
  }

  function drawWind(svg, value) {
    const ch = WIND_CHARS[value - 1];
    addCjkText(svg, ch, 30, 45.5, 40, COLORS.windSlate, 700);
  }

  function drawWhiteDragonFrame(svg) {
    const g = svgEl('g');

    // Outer royal-blue frame
    g.appendChild(
      svgEl('rect', {
        x: 11,
        y: 18.5,
        width: 38,
        height: 49,
        rx: 4,
        fill: 'none',
        stroke: COLORS.blue,
        'stroke-width': 3.2,
      })
    );

    // Inner silver hairline frame
    g.appendChild(
      svgEl('rect', {
        x: 15.8,
        y: 23.3,
        width: 28.4,
        height: 39.4,
        rx: 1.8,
        fill: 'none',
        stroke: COLORS.silver,
        'stroke-width': 1.25,
      })
    );

    // Subtle royal-blue corner accents inside the frame
    const corners = [
      'M 15.8 29 V 23.3 H 21.5',
      'M 38.5 23.3 H 44.2 V 29',
      'M 15.8 57 V 62.7 H 21.5',
      'M 38.5 62.7 H 44.2 V 57',
    ];
    for (const d of corners) {
      g.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: COLORS.blue,
          'stroke-width': 1.6,
          'stroke-linecap': 'square',
        })
      );
    }

    svg.appendChild(g);
  }

  function drawDragon(svg, value) {
    if (value === 1) {
      addCjkText(svg, DRAGON_CHARS[0], 30, 45.5, 42, COLORS.red, 700);
    } else if (value === 2) {
      addCjkText(svg, DRAGON_CHARS[1], 30, 45.5, 40, COLORS.green, 700);
    } else {
      drawWhiteDragonFrame(svg);
    }
  }

  function drawBonusNumberBadge(svg, value, fill, isSquare) {
    const g = svgEl('g');
    if (isSquare) {
      g.appendChild(
        svgEl('rect', {
          x: 44.8,
          y: 4.5,
          width: 10.2,
          height: 10.2,
          rx: 2.4,
          fill,
        })
      );
    } else {
      g.appendChild(
        svgEl('circle', {
          cx: 49.9,
          cy: 9.6,
          r: 5.2,
          fill,
        })
      );
    }
    const num = svgEl('text', {
      x: 49.9,
      y: 12.1,
      fill: COLORS.ivory,
      'font-family': LABEL_FONT,
      'font-size': 7.4,
      'font-weight': 700,
      'text-anchor': 'middle',
    });
    num.textContent = String(value);
    g.appendChild(num);
    svg.appendChild(g);
  }

  function drawFlower(svg, value) {
    const cx = 30;
    const cy = 45.5;
    const g = svgEl('g');

    // Outer dotted gold-tinted floral ring
    g.appendChild(
      svgEl('circle', {
        cx,
        cy,
        r: 22.8,
        fill: 'none',
        stroke: COLORS.gold,
        'stroke-width': 0.9,
        'stroke-dasharray': '1.6 2.6',
        opacity: 0.75,
      })
    );

    // Soft blush floral medallion + rose border
    g.appendChild(
      svgEl('circle', {
        cx,
        cy,
        r: 20.2,
        fill: COLORS.flowerTint,
        stroke: COLORS.flowerRing,
        'stroke-width': 1.5,
      })
    );

    // Subtle 8-petal wreath marks around the medallion rim
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const px = cx + Math.cos(angle) * 20.2;
      const py = cy + Math.sin(angle) * 20.2;
      g.appendChild(
        svgEl('circle', {
          cx: px.toFixed(2),
          cy: py.toFixed(2),
          r: i % 2 === 0 ? 1.8 : 1.15,
          fill: i % 2 === 0 ? COLORS.flowerRose : COLORS.gold,
          opacity: i % 2 === 0 ? 0.85 : 0.8,
        })
      );
    }

    svg.appendChild(g);
    addCjkText(svg, FLOWER_CHARS[value - 1], cx, cy - 0.5, 26, COLORS.flowerInk, 700);
    drawBonusNumberBadge(svg, value, COLORS.flowerInk, false);
  }

  function drawSeasonEmblem(g, value, cx, cy, color) {
    if (value === 1) {
      // Spring: twin sprout leaf
      g.appendChild(
        svgEl('path', {
          d: `M ${cx} ${cy + 3.4} Q ${cx - 5.2} ${cy + 1.2} ${cx - 4.4} ${cy - 3} Q ${cx - 0.5} ${cy - 1.5} ${cx} ${cy + 2.5} Q ${cx + 0.8} ${cy - 2} ${cx + 4.6} ${cy - 3.2} Q ${cx + 5.2} ${cy + 1.4} ${cx} ${cy + 3.4} Z`,
          fill: color,
          opacity: 0.88,
        })
      );
    } else if (value === 2) {
      // Summer: crisp sun disk + 8 short rays
      g.appendChild(svgEl('circle', { cx, cy, r: 2.3, fill: color, opacity: 0.9 }));
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        g.appendChild(
          svgEl('line', {
            x1: (cx + Math.cos(angle) * 3.2).toFixed(2),
            y1: (cy + Math.sin(angle) * 3.2).toFixed(2),
            x2: (cx + Math.cos(angle) * 4.5).toFixed(2),
            y2: (cy + Math.sin(angle) * 4.5).toFixed(2),
            stroke: color,
            'stroke-width': 0.95,
            'stroke-linecap': 'round',
          })
        );
      }
    } else if (value === 3) {
      // Autumn: crisp stylized fan/maple diamond
      g.appendChild(
        svgEl('polygon', {
          points: `${cx},${cy - 4} ${cx + 2},${cy - 1.4} ${cx + 4.8},${cy - 1.8} ${cx + 2.6},${cy + 1.2} ${cx},${cy + 3.6} ${cx - 2.6},${cy + 1.2} ${cx - 4.8},${cy - 1.8} ${cx - 2},${cy - 1.4}`,
          fill: color,
          opacity: 0.88,
        })
      );
    } else {
      // Winter: crisp 6-point snowflake
      for (let i = 0; i < 3; i++) {
        const angle = (i * Math.PI) / 3;
        const dx = Math.cos(angle) * 4.2;
        const dy = Math.sin(angle) * 4.2;
        g.appendChild(
          svgEl('line', {
            x1: (cx - dx).toFixed(2),
            y1: (cy - dy).toFixed(2),
            x2: (cx + dx).toFixed(2),
            y2: (cy + dy).toFixed(2),
            stroke: color,
            'stroke-width': 1.0,
            'stroke-linecap': 'round',
          })
        );
      }
      g.appendChild(svgEl('circle', { cx, cy, r: 1.35, fill: color }));
    }
  }

  function drawSeason(svg, value) {
    const palettes = [
      { ink: COLORS.seasonSpring, tint: COLORS.seasonSpringTint, ring: COLORS.seasonSpringRing },
      { ink: COLORS.seasonSummer, tint: COLORS.seasonSummerTint, ring: COLORS.seasonSummerRing },
      { ink: COLORS.seasonAutumn, tint: COLORS.seasonAutumnTint, ring: COLORS.seasonAutumnRing },
      { ink: COLORS.seasonWinter, tint: COLORS.seasonWinterTint, ring: COLORS.seasonWinterRing },
    ];
    const pal = palettes[value - 1];
    const g = svgEl('g');

    // Outer framed panel (square-corner motif distinct from circular flower wreath)
    g.appendChild(
      svgEl('rect', {
        x: 9.5,
        y: 21.5,
        width: 41,
        height: 46,
        rx: 5.5,
        fill: pal.tint,
        stroke: pal.ink,
        'stroke-width': 1.7,
      })
    );

    // Delicate inner hairline frame
    g.appendChild(
      svgEl('rect', {
        x: 12.8,
        y: 24.8,
        width: 34.4,
        height: 39.4,
        rx: 3.4,
        fill: 'none',
        stroke: pal.ring,
        'stroke-width': 1.1,
      })
    );

    drawSeasonEmblem(g, value, 30, 58.6, pal.ink);
    svg.appendChild(g);

    addCjkText(svg, SEASON_CHARS[value - 1], 30, 40.5, 27, pal.ink, 700);
    drawBonusNumberBadge(svg, value, pal.ink, true);
  }

  function drawTileBackArt(svg) {
    // Deep emerald outer shell
    svg.appendChild(
      svgEl('rect', {
        x: 0.75,
        y: 0.75,
        width: VIEW_W - 1.5,
        height: VIEW_H - 1.5,
        rx: 5,
        fill: COLORS.jadeBase,
        stroke: COLORS.jadeOuter,
        'stroke-width': 1.2,
      })
    );

    // Recessed lighter jade panel
    svg.appendChild(
      svgEl('rect', {
        x: 4.5,
        y: 4.5,
        width: VIEW_W - 9,
        height: VIEW_H - 9,
        rx: 3.5,
        fill: COLORS.jadePanel,
        stroke: COLORS.jadeLine,
        'stroke-width': 1,
      })
    );

    // Delicate inner border
    svg.appendChild(
      svgEl('rect', {
        x: 8.5,
        y: 8.5,
        width: VIEW_W - 17,
        height: VIEW_H - 17,
        rx: 2,
        fill: 'none',
        stroke: COLORS.jadeTint,
        'stroke-width': 0.9,
        opacity: 0.55,
      })
    );

    // Minimalist geometric diamond lattice
    const lattice = svgEl('g', {
      fill: 'none',
      stroke: COLORS.jadeTint,
      'stroke-width': 0.85,
      opacity: 0.36,
    });
    const lines = [
      [30, 12, 48, 40],
      [48, 40, 30, 68],
      [30, 68, 12, 40],
      [12, 40, 30, 12],
      [30, 22, 41, 40],
      [41, 40, 30, 58],
      [30, 58, 19, 40],
      [19, 40, 30, 22],
      [12, 22, 48, 58],
      [48, 22, 12, 58],
    ];
    for (const [x1, y1, x2, y2] of lines) {
      lattice.appendChild(svgEl('line', { x1, y1, x2, y2 }));
    }
    svg.appendChild(lattice);

    // Center diamond medallion
    svg.appendChild(
      svgEl('polygon', {
        points: '30,31 38,40 30,49 22,40',
        fill: COLORS.jadeBase,
        stroke: COLORS.jadeTint,
        'stroke-width': 1.2,
        opacity: 0.9,
      })
    );
    svg.appendChild(
      svgEl('polygon', {
        points: '30,35.5 34.2,40 30,44.5 25.8,40',
        fill: COLORS.jadeLine,
        opacity: 0.85,
      })
    );
  }

  function resolveTileIndex(tile) {
    if (!tile || typeof tile !== 'object') {
      throw new TypeError('renderTile requires a tile object');
    }
    const idx = Number(tile.index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= ALL_TILE_COUNT) {
      throw new RangeError(`Tile index out of range: ${tile.index}`);
    }
    return idx;
  }

  function applyTileClasses(el, opts, extra) {
    el.classList.add('mj-tile');
    if (extra) el.classList.add(extra);
    if (!opts) return;
    if (opts.mini) el.classList.add('mini');
    if (opts.selected) el.classList.add('selected');
    if (opts.highlighted) el.classList.add('highlighted');
    if (opts.latest) el.classList.add('latest');
    if (opts.winning) el.classList.add('winning');
    if (opts.clickable) el.classList.add('clickable');
  }

  let visualStyle = 'classic';
  let hasPreloaded = false;

  function normalizeStyle(style) {
    return style === 'minimal' ? 'minimal' : 'classic';
  }

  function preloadWebpAssets() {
    if (hasPreloaded || typeof window === 'undefined' || typeof Image === 'undefined') return;
    hasPreloaded = true;
    for (let i = 0; i < ALL_TILE_COUNT; i++) {
      const pre = new Image();
      pre.src = `/assets/tiles/${i}.webp`;
    }
    const back = new Image();
    back.src = '/assets/tiles/back.webp';
  }

  function getVisualStyle() {
    return visualStyle;
  }

  function setVisualStyle(style) {
    visualStyle = normalizeStyle(style);
    if (visualStyle === 'classic') {
      preloadWebpAssets();
    }
    return visualStyle;
  }

  function buildTileFaceSvg(index, label) {
    const svg = createBaseSvg();
    drawTileFaceBase(svg, label);
    if (index <= 8) {
      drawWan(svg, index + 1);
    } else if (index <= 17) {
      drawTong(svg, index - 8);
    } else if (index <= 26) {
      drawSuo(svg, index - 17);
    } else if (index <= 30) {
      drawWind(svg, index - 26);
    } else if (index <= 33) {
      drawDragon(svg, index - 30);
    } else if (index <= 37) {
      drawFlower(svg, index - 33);
    } else {
      drawSeason(svg, index - 37);
    }
    return svg;
  }

  function renderTile(tile, opts) {
    const index = resolveTileIndex(tile);
    const label =
      typeof tile.label === 'string' && tile.label.length > 0
        ? tile.label
        : TILE_LABELS[index];

    const el = document.createElement('div');
    applyTileClasses(el, opts);
    el.dataset.index = String(index);
    if (tile.id != null) {
      el.dataset.tileId = String(tile.id);
    }
    el.title = label;
    el.setAttribute('aria-label', label);

    if (visualStyle === 'minimal') {
      el.appendChild(buildTileFaceSvg(index, label));
      return el;
    }

    const img = document.createElement('img');
    img.className = 'mj-tile-img';
    img.src = `/assets/tiles/${index}.webp`;
    img.alt = label;
    img.draggable = false;
    img.decoding = 'async';
    img.addEventListener('error', () => {
      if (img.parentNode !== el) return;
      el.replaceChild(buildTileFaceSvg(index, label), img);
    }, { once: true });

    el.appendChild(img);
    return el;
  }

  function renderTileBack(opts) {
    const el = document.createElement('div');
    applyTileClasses(el, opts, 'mj-tile-back');
    el.setAttribute('aria-label', 'Face-down tile');

    if (visualStyle === 'minimal') {
      const svg = createBaseSvg();
      drawTileBackArt(svg);
      el.appendChild(svg);
      return el;
    }

    const img = document.createElement('img');
    img.className = 'mj-tile-img';
    img.src = '/assets/tiles/back.webp';
    img.alt = 'Face-down tile';
    img.draggable = false;
    img.decoding = 'async';
    img.addEventListener('error', () => {
      if (img.parentNode !== el) return;
      const svg = createBaseSvg();
      drawTileBackArt(svg);
      el.replaceChild(svg, img);
    }, { once: true });

    el.appendChild(img);
    return el;
  }

  // Warm the browser cache in the background when Classic style is active
  if (typeof window !== 'undefined' && typeof Image !== 'undefined') {
    const rootStyle =
      document.documentElement && document.documentElement.dataset
        ? document.documentElement.dataset.visualStyle
        : null;
    if (rootStyle === 'minimal') {
      visualStyle = 'minimal';
    }
    const maybePreload = () => {
      if (visualStyle === 'classic') preloadWebpAssets();
    };
    if (document.readyState === 'complete') {
      setTimeout(maybePreload, 120);
    } else {
      window.addEventListener('load', () => setTimeout(maybePreload, 120), { once: true });
    }
  }

  window.MahjongTiles = Object.freeze({
    renderTile,
    renderTileBack,
    getVisualStyle,
    setVisualStyle,
    TILE_COUNT,
    ALL_TILE_COUNT,
  });
})();

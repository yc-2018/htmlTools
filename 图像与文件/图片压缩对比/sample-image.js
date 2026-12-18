(function () {
  "use strict";

  function seededRandom(seed) {
    let value = seed >>> 0;
    return function () {
      value += 0x6d2b79f5;
      let t = value;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function fillPolygon(context, points, fillStyle) {
    context.beginPath();
    context.moveTo(points[0][0], points[0][1]);
    for (let index = 1; index < points.length; index += 1) {
      context.lineTo(points[index][0], points[index][1]);
    }
    context.closePath();
    context.fillStyle = fillStyle;
    context.fill();
  }

  function roundedRectPath(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
  }

  function drawPine(context, x, baseY, height, width, color) {
    context.save();
    context.fillStyle = color;
    context.fillRect(x - width * 0.045, baseY - height * 0.17, width * 0.09, height * 0.19);

    for (let tier = 0; tier < 5; tier += 1) {
      const top = baseY - height + tier * height * 0.145;
      const bottom = top + height * 0.39;
      const halfWidth = width * (0.13 + tier * 0.092);
      context.beginPath();
      context.moveTo(x, top);
      context.lineTo(x + halfWidth * 0.38, bottom - height * 0.045);
      context.lineTo(x + halfWidth, bottom);
      context.lineTo(x + halfWidth * 0.42, bottom + height * 0.014);
      context.lineTo(x + halfWidth * 0.58, bottom + height * 0.05);
      context.lineTo(x + halfWidth * 0.12, bottom + height * 0.04);
      context.lineTo(x, bottom + height * 0.085);
      context.lineTo(x - halfWidth * 0.12, bottom + height * 0.04);
      context.lineTo(x - halfWidth * 0.58, bottom + height * 0.05);
      context.lineTo(x - halfWidth * 0.42, bottom + height * 0.014);
      context.lineTo(x - halfWidth, bottom);
      context.lineTo(x - halfWidth * 0.38, bottom - height * 0.045);
      context.closePath();
      context.fill();
    }
    context.restore();
  }

  async function renderSampleImage() {
    const width = 1800;
    const height = 1200;
    const twoPi = Math.PI * 2;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("当前浏览器无法生成示例图片。");
    }

    const sky = context.createLinearGradient(0, 0, 0, 860);
    sky.addColorStop(0, "#0b2938");
    sky.addColorStop(0.3, "#384b5d");
    sky.addColorStop(0.52, "#b46362");
    sky.addColorStop(0.72, "#ee9f69");
    sky.addColorStop(1, "#f6d396");
    context.fillStyle = sky;
    context.fillRect(0, 0, width, height);

    const horizonGlow = context.createLinearGradient(0, 390, 0, 825);
    horizonGlow.addColorStop(0, "rgba(246, 160, 107, 0)");
    horizonGlow.addColorStop(0.65, "rgba(252, 194, 130, 0.38)");
    horizonGlow.addColorStop(1, "rgba(252, 218, 164, 0.14)");
    context.fillStyle = horizonGlow;
    context.fillRect(0, 390, width, 440);

    const halo = context.createRadialGradient(1270, 432, 24, 1270, 432, 372);
    halo.addColorStop(0, "rgba(255, 238, 184, 0.92)");
    halo.addColorStop(0.28, "rgba(255, 200, 126, 0.42)");
    halo.addColorStop(1, "rgba(255, 168, 108, 0)");
    context.fillStyle = halo;
    context.fillRect(870, 30, 800, 800);

    context.beginPath();
    context.arc(1270, 432, 116, 0, twoPi);
    context.fillStyle = "#ffe4a2";
    context.fill();

    context.save();
    context.fillStyle = "rgba(255, 225, 195, 0.17)";
    const wisps = [
      [230, 308, 260, 11, -0.03],
      [420, 355, 195, 8, 0.02],
      [950, 245, 230, 10, -0.02],
      [1130, 615, 270, 9, 0.01],
      [150, 490, 160, 8, 0.015]
    ];
    for (const [cx, cy, rx, ry, rotation] of wisps) {
      context.beginPath();
      context.ellipse(cx, cy, rx, ry, rotation, 0, twoPi);
      context.fill();
    }
    context.restore();

    const farMountain = context.createLinearGradient(0, 535, 0, 870);
    farMountain.addColorStop(0, "#967188");
    farMountain.addColorStop(0.56, "#6a5e78");
    farMountain.addColorStop(1, "#4b566d");
    fillPolygon(
      context,
      [
        [0, 786], [130, 700], [255, 618], [350, 664], [470, 536], [580, 638],
        [690, 570], [810, 664], [940, 586], [1065, 681], [1210, 600], [1350, 678],
        [1490, 590], [1620, 654], [1800, 559], [1800, 874], [0, 874]
      ],
      farMountain
    );
    fillPolygon(context, [[470, 536], [506, 586], [480, 578], [461, 600], [433, 577]], "rgba(255, 227, 203, 0.5)");
    fillPolygon(context, [[940, 586], [972, 627], [949, 620], [931, 641], [908, 618]], "rgba(255, 227, 203, 0.36)");
    fillPolygon(context, [[1490, 590], [1519, 626], [1497, 620], [1479, 639], [1455, 618]], "rgba(255, 227, 203, 0.32)");

    const mist = context.createLinearGradient(0, 660, 0, 870);
    mist.addColorStop(0, "rgba(252, 191, 134, 0)");
    mist.addColorStop(0.62, "rgba(252, 191, 134, 0.25)");
    mist.addColorStop(1, "rgba(67, 74, 87, 0.05)");
    context.fillStyle = mist;
    context.fillRect(0, 660, width, 215);

    const middleMountain = context.createLinearGradient(0, 620, 0, 900);
    middleMountain.addColorStop(0, "#405464");
    middleMountain.addColorStop(1, "#203745");
    fillPolygon(
      context,
      [
        [0, 824], [150, 746], [300, 787], [455, 684], [595, 772], [730, 711],
        [872, 797], [1004, 733], [1138, 791], [1290, 695], [1440, 763],
        [1572, 690], [1700, 750], [1800, 710], [1800, 860], [0, 860]
      ],
      middleMountain
    );

    const lake = context.createLinearGradient(0, 824, 0, height);
    lake.addColorStop(0, "#665c65");
    lake.addColorStop(0.18, "#3e505b");
    lake.addColorStop(0.56, "#1b3d49");
    lake.addColorStop(1, "#0b2733");
    context.fillStyle = lake;
    context.fillRect(0, 828, width, height - 828);

    context.save();
    context.translate(1270, 952);
    context.scale(1, 0.24);
    const reflection = context.createRadialGradient(0, 0, 12, 0, 0, 470);
    reflection.addColorStop(0, "rgba(255, 219, 157, 0.7)");
    reflection.addColorStop(0.42, "rgba(255, 181, 119, 0.27)");
    reflection.addColorStop(1, "rgba(255, 170, 105, 0)");
    context.fillStyle = reflection;
    context.beginPath();
    context.arc(0, 0, 470, 0, twoPi);
    context.fill();
    context.restore();

    const rng = seededRandom(24031);
    for (let index = 0; index < 42; index += 1) {
      const progress = index / 41;
      const y = 850 + Math.pow(progress, 1.25) * 288;
      const x = 1270 + (rng() - 0.5) * (58 + progress * 360);
      const w = 88 + rng() * 260;
      context.fillStyle = `rgba(255, 216, 157, ${0.05 + (1 - progress) * 0.19})`;
      roundedRectPath(context, x - w / 2, y, w, 2 + rng() * 3.2, 3);
      context.fill();
    }
    for (let index = 0; index < 52; index += 1) {
      const y = 850 + rng() * 310;
      const x = rng() * width;
      const w = 90 + rng() * 310;
      context.fillStyle = `rgba(7, 28, 37, ${0.09 + rng() * 0.15})`;
      roundedRectPath(context, x - w / 2, y, w, 1.5 + rng() * 2.5, 2);
      context.fill();
    }

    context.save();
    context.translate(645, 928);
    context.fillStyle = "#0b222b";
    context.beginPath();
    context.moveTo(0, 28);
    context.quadraticCurveTo(62, 53, 158, 28);
    context.lineTo(136, 14);
    context.lineTo(25, 14);
    context.closePath();
    context.fill();
    context.beginPath();
    context.arc(93, -11, 10, 0, twoPi);
    context.fill();
    context.beginPath();
    context.moveTo(76, 1);
    context.lineTo(111, 1);
    context.lineTo(107, 26);
    context.lineTo(79, 26);
    context.closePath();
    context.fill();
    context.strokeStyle = "#0b222b";
    context.lineWidth = 3;
    context.lineCap = "round";
    context.beginPath();
    context.moveTo(118, 20);
    context.lineTo(166, -22);
    context.stroke();
    context.globalAlpha = 0.18;
    context.beginPath();
    context.ellipse(83, 67, 86, 8, 0, 0, twoPi);
    context.fill();
    context.restore();

    context.save();
    context.strokeStyle = "rgba(255, 232, 205, 0.58)";
    context.lineWidth = 4;
    context.lineCap = "round";
    const birds = [[790, 357, 1], [852, 328, 0.78], [913, 373, 0.58], [754, 405, 0.46]];
    for (const [birdX, birdY, scale] of birds) {
      context.beginPath();
      context.moveTo(birdX - 17 * scale, birdY);
      context.quadraticCurveTo(birdX - 7 * scale, birdY - 9 * scale, birdX, birdY);
      context.quadraticCurveTo(birdX + 7 * scale, birdY - 9 * scale, birdX + 17 * scale, birdY);
      context.stroke();
    }
    context.restore();

    const noiseCanvas = document.createElement("canvas");
    noiseCanvas.width = 450;
    noiseCanvas.height = 300;
    const noiseContext = noiseCanvas.getContext("2d");
    if (noiseContext) {
      const noise = noiseContext.createImageData(noiseCanvas.width, noiseCanvas.height);
      const noiseRng = seededRandom(8191);
      for (let index = 0; index < noise.data.length; index += 4) {
        const shade = Math.floor(68 + noiseRng() * 168);
        noise.data[index] = shade;
        noise.data[index + 1] = shade;
        noise.data[index + 2] = shade;
        noise.data[index + 3] = Math.floor(24 + noiseRng() * 28);
      }
      noiseContext.putImageData(noise, 0, 0);
      context.save();
      context.globalCompositeOperation = "soft-light";
      context.globalAlpha = 0.56;
      context.imageSmoothingEnabled = false;
      context.drawImage(noiseCanvas, 0, 0, width, height);
      context.restore();
    }

    const leftBank = context.createLinearGradient(0, 1000, 0, height);
    leftBank.addColorStop(0, "#102c30");
    leftBank.addColorStop(1, "#071a21");
    context.beginPath();
    context.moveTo(0, 1048);
    context.bezierCurveTo(150, 996, 330, 1007, 495, 1050);
    context.bezierCurveTo(565, 1072, 610, 1125, 622, height);
    context.lineTo(0, height);
    context.closePath();
    context.fillStyle = leftBank;
    context.fill();

    const rightBank = context.createLinearGradient(0, 990, 0, height);
    rightBank.addColorStop(0, "#142f32");
    rightBank.addColorStop(1, "#071a21");
    context.beginPath();
    context.moveTo(1320, height);
    context.bezierCurveTo(1420, 1115, 1565, 1025, 1800, 982);
    context.lineTo(1800, height);
    context.closePath();
    context.fillStyle = rightBank;
    context.fill();

    drawPine(context, 98, 1124, 362, 156, "#0a2028");
    drawPine(context, 230, 1138, 484, 228, "#0b252b");
    drawPine(context, 360, 1124, 394, 176, "#0d2a2d");
    drawPine(context, 462, 1120, 284, 128, "#102f31");
    drawPine(context, 1700, 1068, 342, 180, "#0a2027");
    drawPine(context, 1772, 1052, 246, 125, "#0e272b");

    context.save();
    context.translate(1515, 887);
    const windowGlow = context.createRadialGradient(102, 68, 2, 102, 68, 86);
    windowGlow.addColorStop(0, "rgba(255, 210, 128, 0.48)");
    windowGlow.addColorStop(1, "rgba(255, 190, 100, 0)");
    context.fillStyle = windowGlow;
    context.beginPath();
    context.arc(102, 68, 86, 0, twoPi);
    context.fill();
    context.fillStyle = "#0b2127";
    context.fillRect(0, 44, 196, 82);
    context.fillRect(142, 5, 22, 46);
    fillPolygon(context, [[-19, 46], [98, -4], [216, 46]], "#0b2127");
    context.fillStyle = "#ffd889";
    roundedRectPath(context, 82, 73, 30, 26, 2);
    context.fill();
    context.strokeStyle = "#0b2127";
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(97, 73);
    context.lineTo(97, 99);
    context.moveTo(82, 86);
    context.lineTo(112, 86);
    context.stroke();
    context.fillStyle = "#0a1e24";
    context.fillRect(161, 83, 19, 43);
    context.restore();

    context.save();
    context.strokeStyle = "rgba(248, 238, 218, 0.28)";
    context.lineWidth = 1.5;
    context.strokeRect(45, 45, width - 90, height - 90);

    context.fillStyle = "rgba(248, 238, 218, 0.94)";
    context.font = '600 21px "Arial", "Segoe UI", sans-serif';
    context.fillText("W A N D E R L U S T   /   0 1", 92, 111);
    context.fillStyle = "rgba(248, 238, 218, 0.52)";
    context.fillRect(92, 132, 408, 2);

    context.fillStyle = "#fbebd3";
    context.font = '800 92px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
    context.fillText("山湖日落", 84, 248);
    context.fillStyle = "rgba(248, 238, 218, 0.8)";
    context.font = 'italic 400 25px Georgia, "Times New Roman", serif';
    context.fillText("a quiet study of light", 94, 294);

    context.textAlign = "right";
    context.fillStyle = "rgba(248, 238, 218, 0.72)";
    context.font = '600 19px "Courier New", monospace';
    context.fillText("31°14′N   121°29′E", width - 88, 112);
    context.fillText("DUSK  /  18:42", width - 88, 143);
    context.textAlign = "left";
    context.font = '600 17px "Courier New", monospace';
    context.fillStyle = "rgba(248, 238, 218, 0.66)";
    context.fillText("FIELD NOTES   —   No. 001", 93, height - 72);
    context.restore();

    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          canvas.width = 0;
          canvas.height = 0;
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error("示例图片生成失败。"));
          }
        },
        "image/jpeg",
        0.97
      );
    });
  }
  window.createSampleImageBlob = renderSampleImage;
})();

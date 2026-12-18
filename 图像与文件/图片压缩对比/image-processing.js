(function () {
  "use strict";

  const HIST_BITS = 5;
  const HIST_SIZE = 1 << HIST_BITS;
  const HIST_AREA = HIST_SIZE * HIST_SIZE * HIST_SIZE;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function imageDataToCanvas(imageData, whiteBackground) {
    const width = imageData.width;
    const height = imageData.height;
    const source = document.createElement("canvas");
    source.width = width;
    source.height = height;
    const context = source.getContext("2d", { willReadFrequently: false });
    if (!context) {
      throw new Error("浏览器无法创建画布。");
    }
    context.putImageData(imageData, 0, 0);
    if (!whiteBackground) {
      return source;
    }
    const output = document.createElement("canvas");
    output.width = width;
    output.height = height;
    const outputContext = output.getContext("2d");
    if (!outputContext) {
      throw new Error("浏览器无法创建画布。");
    }
    outputContext.fillStyle = "#ffffff";
    outputContext.fillRect(0, 0, width, height);
    outputContext.drawImage(source, 0, 0);
    source.width = 0;
    source.height = 0;
    return output;
  }

  function scaleImageData(imageData, width, height, method) {
    const pixelated = method === "browser-pixelated";
    const quality = method === "browser-low"
      ? "low"
      : method === "browser-medium"
        ? "medium"
        : "high";
    const source = imageDataToCanvas(imageData, false);
    const output = document.createElement("canvas");
    output.width = width;
    output.height = height;
    const context = output.getContext("2d");
    if (!context) {
      throw new Error("浏览器无法创建画布。");
    }
    context.imageSmoothingEnabled = !pixelated;
    context.imageSmoothingQuality = quality;
    context.drawImage(source, 0, 0, width, height);
    source.width = 0;
    source.height = 0;
    const result = context.getImageData(0, 0, width, height);
    output.width = 0;
    output.height = 0;
    return result;
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      const callback = (blob) => {
        if (!blob) {
          reject(new Error("浏览器没有生成图片。"));
          return;
        }
        resolve(blob);
      };
      try {
        if (typeof quality === "number") {
          canvas.toBlob(callback, type, quality);
        } else {
          canvas.toBlob(callback, type);
        }
      } catch (error) {
        reject(new Error("浏览器无法导出这张图片。"));
      }
    });
  }

  function binKey(r, g, b) {
    const shift = 8 - HIST_BITS;
    return (((r >> shift) << (HIST_BITS * 2)) | ((g >> shift) << HIST_BITS) | (b >> shift));
  }

  function makeBox(binIndices, counts, sumR, sumG, sumB, bins) {
    let total = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    let minR = 255;
    let maxR = 0;
    let minG = 255;
    let maxG = 0;
    let minB = 255;
    let maxB = 0;
    for (const index of binIndices) {
      const count = counts[index];
      total += count;
      r += sumR[index];
      g += sumG[index];
      b += sumB[index];
      const center = bins[index];
      minR = Math.min(minR, center.r);
      maxR = Math.max(maxR, center.r);
      minG = Math.min(minG, center.g);
      maxG = Math.max(maxG, center.g);
      minB = Math.min(minB, center.b);
      maxB = Math.max(maxB, center.b);
    }
    const safeTotal = Math.max(total, 1);
    return {
      indices: binIndices,
      count: total,
      r: r / safeTotal,
      g: g / safeTotal,
      b: b / safeTotal,
      minR,
      maxR,
      minG,
      maxG,
      minB,
      maxB
    };
  }

  function splitBox(box, counts, sumR, sumG, sumB, bins) {
    if (box.indices.length < 2) {
      return [box];
    }
    const rangeR = box.maxR - box.minR;
    const rangeG = box.maxG - box.minG;
    const rangeB = box.maxB - box.minB;
    let axis = "r";
    if (rangeG >= rangeR && rangeG >= rangeB) {
      axis = "g";
    } else if (rangeB >= rangeR && rangeB >= rangeG) {
      axis = "b";
    }
    const sorted = box.indices.slice().sort((left, right) => bins[left][axis] - bins[right][axis]);
    const half = box.count / 2;
    let accumulated = 0;
    let splitIndex = 1;
    for (let index = 0; index < sorted.length - 1; index += 1) {
      accumulated += counts[sorted[index]];
      if (accumulated >= half) {
        splitIndex = index + 1;
        break;
      }
    }
    splitIndex = clamp(splitIndex, 1, sorted.length - 1);
    return [
      makeBox(sorted.slice(0, splitIndex), counts, sumR, sumG, sumB, bins),
      makeBox(sorted.slice(splitIndex), counts, sumR, sumG, sumB, bins)
    ];
  }

  function buildPalette(data, maxColors) {
    const counts = new Float64Array(HIST_AREA);
    const sumR = new Float64Array(HIST_AREA);
    const sumG = new Float64Array(HIST_AREA);
    const sumB = new Float64Array(HIST_AREA);
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] < 8) {
        continue;
      }
      const key = binKey(data[index], data[index + 1], data[index + 2]);
      counts[key] += 1;
      sumR[key] += data[index];
      sumG[key] += data[index + 1];
      sumB[key] += data[index + 2];
    }

    const bins = new Array(HIST_AREA);
    const occupied = [];
    const shift = 8 - HIST_BITS;
    for (let key = 0; key < HIST_AREA; key += 1) {
      if (!counts[key]) {
        continue;
      }
      const r = (key >> (HIST_BITS * 2)) & (HIST_SIZE - 1);
      const g = (key >> HIST_BITS) & (HIST_SIZE - 1);
      const b = key & (HIST_SIZE - 1);
      bins[key] = {
        r: r * (1 << shift) + (1 << (shift - 1)),
        g: g * (1 << shift) + (1 << (shift - 1)),
        b: b * (1 << shift) + (1 << (shift - 1))
      };
      occupied.push(key);
    }

    if (!occupied.length) {
      return null;
    }

    let boxes = [makeBox(occupied, counts, sumR, sumG, sumB, bins)];
    const colorLimit = clamp(maxColors, 2, 256);
    while (boxes.length < colorLimit) {
      let targetIndex = -1;
      let targetCount = -1;
      for (let index = 0; index < boxes.length; index += 1) {
        const box = boxes[index];
        if (box.indices.length > 1 && box.count > targetCount) {
          targetCount = box.count;
          targetIndex = index;
        }
      }
      if (targetIndex < 0) {
        break;
      }
      const target = boxes[targetIndex];
      const split = splitBox(target, counts, sumR, sumG, sumB, bins);
      boxes.splice(targetIndex, 1, ...split);
    }

    const palette = new Uint8Array(boxes.length * 3);
    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index];
      palette[index * 3] = clamp(Math.round(box.r), 0, 255);
      palette[index * 3 + 1] = clamp(Math.round(box.g), 0, 255);
      palette[index * 3 + 2] = clamp(Math.round(box.b), 0, 255);
    }
    return { palette, colorCount: boxes.length };
  }

  function buildLookup(palette, colorCount) {
    const lookup = new Uint8Array(HIST_AREA);
    const shift = 8 - HIST_BITS;
    for (let key = 0; key < HIST_AREA; key += 1) {
      const r = ((key >> (HIST_BITS * 2)) & (HIST_SIZE - 1)) * (1 << shift) + (1 << (shift - 1));
      const g = ((key >> HIST_BITS) & (HIST_SIZE - 1)) * (1 << shift) + (1 << (shift - 1));
      const b = (key & (HIST_SIZE - 1)) * (1 << shift) + (1 << (shift - 1));
      let bestDistance = Infinity;
      let bestIndex = 0;
      for (let index = 0; index < colorCount; index += 1) {
        const dr = r - palette[index * 3];
        const dg = g - palette[index * 3 + 1];
        const db = b - palette[index * 3 + 2];
        const distance = dr * dr + dg * dg + db * db;
        if (distance < bestDistance) {
          bestDistance = distance;
          bestIndex = index;
        }
      }
      lookup[key] = bestIndex;
    }
    return lookup;
  }

  function quantizeImageData(imageData, maxColors, dither) {
    const paletteInfo = buildPalette(imageData.data, maxColors);
    if (!paletteInfo) {
      return new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
    }
    const palette = paletteInfo.palette;
    const colorCount = paletteInfo.colorCount;
    const lookup = buildLookup(palette, colorCount);
    const width = imageData.width;
    const height = imageData.height;
    const source = imageData.data;
    const output = new Uint8ClampedArray(source.length);
    const strength = clamp(Number(dither) || 0, 0, 1);

    if (strength <= 0) {
      for (let index = 0; index < source.length; index += 4) {
        const key = binKey(source[index], source[index + 1], source[index + 2]);
        const paletteIndex = lookup[key] * 3;
        output[index] = palette[paletteIndex];
        output[index + 1] = palette[paletteIndex + 1];
        output[index + 2] = palette[paletteIndex + 2];
        output[index + 3] = source[index + 3];
      }
      return new ImageData(output, width, height);
    }

    let currentR = new Float32Array(width + 2);
    let currentG = new Float32Array(width + 2);
    let currentB = new Float32Array(width + 2);
    let nextR = new Float32Array(width + 2);
    let nextG = new Float32Array(width + 2);
    let nextB = new Float32Array(width + 2);

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        const alpha = source[index + 3];
        if (alpha < 8) {
          output[index + 3] = alpha;
          continue;
        }
        const r = clamp(source[index] + currentR[x + 1], 0, 255);
        const g = clamp(source[index + 1] + currentG[x + 1], 0, 255);
        const b = clamp(source[index + 2] + currentB[x + 1], 0, 255);
        const key = binKey(Math.round(r), Math.round(g), Math.round(b));
        const paletteIndex = lookup[key] * 3;
        const pr = palette[paletteIndex];
        const pg = palette[paletteIndex + 1];
        const pb = palette[paletteIndex + 2];
        output[index] = pr;
        output[index + 1] = pg;
        output[index + 2] = pb;
        output[index + 3] = alpha;

        const errR = (r - pr) * strength;
        const errG = (g - pg) * strength;
        const errB = (b - pb) * strength;
        currentR[x + 2] += errR * 0.4375;
        currentG[x + 2] += errG * 0.4375;
        currentB[x + 2] += errB * 0.4375;
        nextR[x] += errR * 0.1875;
        nextG[x] += errG * 0.1875;
        nextB[x] += errB * 0.1875;
        nextR[x + 1] += errR * 0.3125;
        nextG[x + 1] += errG * 0.3125;
        nextB[x + 1] += errB * 0.3125;
        nextR[x + 2] += errR * 0.0625;
        nextG[x + 2] += errG * 0.0625;
        nextB[x + 2] += errB * 0.0625;
      }
      const swapR = currentR;
      const swapG = currentG;
      const swapB = currentB;
      currentR = nextR;
      currentG = nextG;
      currentB = nextB;
      nextR = swapR;
      nextG = swapG;
      nextB = swapB;
      nextR.fill(0);
      nextG.fill(0);
      nextB.fill(0);
    }
    return new ImageData(output, width, height);
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) {
      return "0 B";
    }
    if (bytes < 1000) {
      return `${Math.round(bytes)} B`;
    }
    const units = ["kB", "MB", "GB"];
    let value = bytes / 1000;
    let unitIndex = 0;
    while (value >= 1000 && unitIndex < units.length - 1) {
      value /= 1000;
      unitIndex += 1;
    }
    const digits = value < 10 ? 2 : value < 100 ? 1 : 0;
    const text = value.toFixed(digits).replace(/\.?0+$/, "");
    return `${text} ${units[unitIndex]}`;
  }

  function formatPercent(value) {
    if (!Number.isFinite(value) || Math.abs(value) < 0.05) {
      return "0";
    }
    const rounded = Math.round(value * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }

  window.ImageProcessing = {
    imageDataToCanvas,
    scaleImageData,
    canvasToBlob,
    quantizeImageData,
    formatBytes,
    formatPercent
  };
})();

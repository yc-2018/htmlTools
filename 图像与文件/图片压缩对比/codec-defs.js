(function () {
  "use strict";

  const CODECS = {
    identity: {
      label: "Original Image",
      short: "Original",
      extension: null,
      mimeType: null,
      bundle: null,
      hint: "直接使用原图文件，不重新编码；开启调整尺寸、减少颜色或旋转后，会按原格式重新编码。",
      options: [],
      advanced: []
    },
    avif: {
      label: "AVIF",
      short: "AVIF",
      extension: "avif",
      mimeType: "image/avif",
      bundle: "avif",
      hint: "AVIF 通常体积很小，支持透明，但编码速度较慢。首次使用会加载约 4.5 MB 的本地编码器。",
      options: [
        { key: "lossless", label: "无损", type: "toggle", default: false },
        { key: "quality", label: "质量", type: "range", min: 0, max: 100, step: 1, default: 50, digits: 0, disabledBy: "lossless" },
        { key: "effort", label: "编码努力", type: "range", min: 0, max: 10, step: 1, default: 4, digits: 0 }
      ],
      advanced: [
        { key: "denoiseLevel", label: "降噪", type: "range", min: 0, max: 50, step: 1, default: 0, digits: 0 },
        { key: "sharpness", label: "锐度", type: "range", min: 0, max: 7, step: 1, default: 0, digits: 0 },
        { key: "subsample", label: "色度抽样", type: "select", default: 1, options: [[1, "4:2:0"], [2, "4:2:2"], [3, "4:4:4"]] },
        { key: "chromaDeltaQ", label: "色度增量质量", type: "toggle", default: false },
        { key: "enableSharpYUV", label: "锐化 RGB → YUV", type: "toggle", default: false }
      ]
    },
    browserJPEG: {
      label: "Browser JPEG",
      short: "JPEG",
      extension: "jpg",
      mimeType: "image/jpeg",
      bundle: null,
      hint: "使用浏览器内置 JPEG 编码器，速度最快；不支持透明，透明区域会铺白底。",
      options: [
        { key: "quality", label: "质量", type: "range", min: 0, max: 1, step: 0.01, default: 0.75, digits: 2 }
      ],
      advanced: []
    },
    browserPNG: {
      label: "Browser PNG",
      short: "PNG",
      extension: "png",
      mimeType: "image/png",
      bundle: null,
      hint: "使用浏览器内置 PNG 编码，无损并保留透明；文件通常比 WebP / AVIF 大。",
      options: [],
      advanced: []
    },
    jxl: {
      label: "JPEG XL (beta)",
      short: "JXL",
      extension: "jxl",
      mimeType: "image/jxl",
      bundle: "jxl",
      hint: "JPEG XL 兼顾压缩率和画质，浏览器不一定能直接预览；本工具内置解码器，首次使用会加载约 2.9 MB 编码器。",
      options: [
        { key: "lossless", label: "无损", type: "toggle", default: false },
        { key: "quality", label: "质量", type: "range", min: 0, max: 100, step: 1, default: 75, digits: 1, disabledBy: "lossless" }
      ],
      advanced: [
        { key: "lossyModular", label: "替代有损模式", type: "toggle", default: false, disabledBy: "lossless" },
        { key: "autoEdgeFilter", label: "自动边缘滤镜", type: "toggle", default: true },
        { key: "decodingSpeedTier", label: "优化解码速度（压缩率更差）", type: "range", min: 0, max: 4, step: 1, default: 0, digits: 0 },
        { key: "photonNoiseIso", label: "噪声等效 ISO", type: "range", min: 0, max: 100, step: 1, default: 0, digits: 0 },
        { key: "progressive", label: "渐进式渲染", type: "toggle", default: false },
        { key: "effort", label: "编码努力", type: "range", min: 1, max: 9, step: 1, default: 7, digits: 0 }
      ]
    },
    mozJPEG: {
      label: "MozJPEG",
      short: "MozJPEG",
      extension: "jpg",
      mimeType: "image/jpeg",
      bundle: "mozjpeg",
      hint: "Mozilla 改进的 JPEG 编码器，压缩率通常优于浏览器内置 JPEG；首次使用会加载约 0.35 MB 编码器。",
      options: [
        { key: "quality", label: "质量", type: "range", min: 0, max: 100, step: 1, default: 75, digits: 0 }
      ],
      advanced: [
        { key: "progressive", label: "渐进式渲染", type: "toggle", default: true },
        { key: "baseline", label: "规范兼容基线（关闭进阶编码）", type: "toggle", default: false },
        { key: "color_space", label: "色彩通道", type: "select", default: 3, options: [[1, "灰度"], [2, "RGB"], [3, "YCbCr"]] },
        { key: "auto_subsample", label: "自动色度抽样", type: "toggle", default: true },
        { key: "separate_chroma_quality", label: "单独色度质量", type: "toggle", default: false },
        { key: "chroma_quality", label: "色度质量", type: "range", min: 0, max: 100, step: 1, default: 75, digits: 0, visibleBy: { key: "separate_chroma_quality", value: true } },
        { key: "smoothing", label: "平滑", type: "range", min: 0, max: 100, step: 1, default: 0, digits: 0 },
        {
          key: "quant_table",
          label: "量化表",
          type: "select",
          default: 3,
          options: [
            [0, "JPEG Annex K"],
            [1, "Flat"],
            [2, "MSSIM-tuned Kodak"],
            [3, "ImageMagick"],
            [4, "PSNR-HVS-M Kodak"],
            [5, "Klein et al"],
            [6, "Watson et al"],
            [7, "Ahumada et al"],
            [8, "Peterson et al"]
          ]
        },
        { key: "trellis_multipass", label: "Trellis 多重处理", type: "toggle", default: false },
        { key: "trellis_opt_table", label: "Trellis 后优化量化表", type: "toggle", default: false },
        { key: "trellis_loops", label: "Trellis 迭代次数", type: "range", min: 1, max: 50, step: 1, default: 1, digits: 0 }
      ]
    },
    oxiPNG: {
      label: "OxiPNG",
      short: "OxiPNG",
      extension: "png",
      mimeType: "image/png",
      bundle: "oxipng",
      hint: "OxiPNG 会对 PNG 做无损优化，保留透明；首次使用会加载约 0.22 MB 编码器。",
      options: [
        { key: "interlace", label: "隔行扫描", type: "toggle", default: false }
      ],
      advanced: [
        { key: "level", label: "优化努力", type: "range", min: 0, max: 6, step: 1, default: 2, digits: 0 }
      ]
    },
    qoi: {
      label: "QOI",
      short: "QOI",
      extension: "qoi",
      mimeType: "image/qoi",
      bundle: "qoi",
      hint: "QOI 是极快的无损格式，但文件通常比 PNG / WebP 大；浏览器不能原生预览，本工具会内置解码。",
      options: [],
      advanced: []
    },
    webP: {
      label: "WebP",
      short: "WebP",
      extension: "webp",
      mimeType: "image/webp",
      bundle: "webp",
      hint: "libwebp 编码，支持透明，兼容性好；首次使用会加载约 0.38 MB 编码器。",
      options: [
        { key: "lossless", label: "无损", type: "toggle", default: false },
        { key: "method", label: "编码努力", type: "range", min: 0, max: 6, step: 1, default: 4, digits: 0 },
        { key: "quality", label: "质量", type: "range", min: 0, max: 100, step: 0.1, default: 75, digits: 1, disabledBy: "lossless" }
      ],
      advanced: [
        { key: "alpha_compression", label: "压缩 Alpha", type: "toggle", default: true },
        { key: "alpha_quality", label: "Alpha 质量", type: "range", min: 0, max: 100, step: 1, default: 100, digits: 0 },
        { key: "alpha_filtering", label: "Alpha 滤镜质量", type: "range", min: 0, max: 2, step: 1, default: 1, digits: 0 },
        { key: "autofilter", label: "自动调整滤镜强度", type: "toggle", default: false },
        { key: "filter_strength", label: "滤镜强度", type: "range", min: 0, max: 100, step: 1, default: 60, digits: 0 },
        { key: "filter_type", label: "强滤镜", type: "toggle", default: true },
        { key: "filter_sharpness", label: "滤镜锐度", type: "range", min: 0, max: 7, step: 1, default: 0, digits: 0 },
        { key: "use_sharp_yuv", label: "锐化 RGB → YUV", type: "toggle", default: false },
        { key: "pass", label: "编码遍数", type: "range", min: 1, max: 10, step: 1, default: 1, digits: 0 },
        { key: "sns_strength", label: "空间噪声整形", type: "range", min: 0, max: 100, step: 1, default: 50, digits: 0 },
        { key: "preprocessing", label: "预处理", type: "select", default: 0, options: [[0, "无"], [1, "段平滑"], [2, "伪随机抖动"]] },
        { key: "segments", label: "分段数", type: "range", min: 1, max: 4, step: 1, default: 4, digits: 0 },
        { key: "partitions", label: "分区数", type: "range", min: 0, max: 3, step: 1, default: 0, digits: 0 },
        { key: "exact", label: "保留透明数据", type: "toggle", default: false }
      ]
    },
    wp2: {
      label: "WebP v2 (unstable)",
      short: "WebP v2",
      extension: "wp2",
      mimeType: "image/wp2",
      bundle: "wp2",
      hint: "实验性 WebP v2 格式；浏览器不能原生预览，本工具内置解码。首次使用会加载约 1.9 MB 编码器。",
      options: [
        { key: "lossless", label: "无损", type: "toggle", default: false },
        { key: "quality", label: "质量", type: "range", min: 0, max: 95, step: 0.1, default: 75, digits: 1, disabledBy: "lossless" },
        { key: "separate_alpha_quality", label: "单独 Alpha 质量", type: "toggle", default: false }
      ],
      advanced: [
        { key: "alpha_quality", label: "Alpha 质量", type: "range", min: 0, max: 100, step: 1, default: 75, digits: 0, visibleBy: { key: "separate_alpha_quality", value: true } },
        { key: "pass", label: "编码遍数", type: "range", min: 1, max: 10, step: 1, default: 1, digits: 0 },
        { key: "sns", label: "空间噪声整形", type: "range", min: 0, max: 100, step: 1, default: 50, digits: 0 },
        { key: "error_diffusion", label: "误差扩散", type: "range", min: 0, max: 100, step: 1, default: 0, digits: 0 },
        { key: "uv_mode", label: "色度抽样", type: "select", default: 3, options: [[3, "自动"], [0, "自适应"], [1, "半分辨率"], [2, "关闭"]] },
        { key: "csp_type", label: "色彩空间", type: "select", default: 0, options: [[0, "YCoCg"], [1, "YCbCr"], [3, "YIQ"]] },
        { key: "use_random_matrix", label: "随机矩阵", type: "toggle", default: false },
        { key: "effort", label: "编码努力", type: "range", min: 0, max: 9, step: 1, default: 5, digits: 0 }
      ]
    }
  };

  const ORDER = [
    "identity",
    "avif",
    "browserJPEG",
    "browserPNG",
    "jxl",
    "mozJPEG",
    "oxiPNG",
    "qoi",
    "webP",
    "wp2"
  ];

  window.ImageCodecDefs = {
    codecs: CODECS,
    order: ORDER
  };
})();

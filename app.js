const canvas = document.querySelector("#editor-canvas");
const ctx = canvas.getContext("2d");

const pasteButton = document.querySelector("#paste-button");
const copyButton = document.querySelector("#copy-button");
const saveButton = document.querySelector("#save-button");
const undoButton = document.querySelector("#undo-button");
const toolButtons = [...document.querySelectorAll(".tool-button")];
const colorInput = document.querySelector("#color-input");
const palette = document.querySelector("#palette");
const sizeInput = document.querySelector("#size-input");
const sizeLabel = document.querySelector("#size-label");
const autoColorToggle = document.querySelector("#auto-color-toggle");
const opacityInput = document.querySelector("#opacity-input");
const opacityLabel = document.querySelector("#opacity-label");
const status = document.querySelector("#status");

const paletteColors = [
  "#ff595e",
  "#ff924c",
  "#ffca3a",
  "#8ac926",
  "#1982c4",
  "#6a4c93",
  "#f8f9fa",
];

const state = {
  image: null,
  history: [],
  isDrawing: false,
  startPoint: null,
  snapshotBeforeShape: null,
  penLastPoint: null,
  tool: "pen",
};

renderPalette();
setTool("pen", { silent: true });
sizeLabel.textContent = `${sizeInput.value}px`;
opacityLabel.textContent = `${opacityInput.value}%`;

sizeInput.addEventListener("input", () => {
  sizeLabel.textContent = `${sizeInput.value}px`;
});

opacityInput.addEventListener("input", () => {
  opacityLabel.textContent = `${opacityInput.value}%`;
});

toolButtons.forEach((button) => {
  button.addEventListener("click", () => {
    setTool(button.dataset.tool);
  });
});

colorInput.addEventListener("input", () => {
  syncPaletteSelection(colorInput.value);
});

autoColorToggle.addEventListener("change", () => {
  setStatus(autoColorToggle.checked ? "自動補色を有効にしました。" : "自動補色を無効にしました。");
});

pasteButton.addEventListener("click", async () => {
  if (!navigator.clipboard?.read) {
    setStatus("このブラウザはボタンからのクリップボード読込に未対応です。Cmd/Ctrl+V を使ってください。");
    return;
  }

  try {
    const items = await navigator.clipboard.read();
    const imageItem = items.find((item) => item.types.some((type) => type.startsWith("image/")));
    if (!imageItem) {
      setStatus("クリップボードに画像がありません。");
      return;
    }

    const imageType = imageItem.types.find((type) => type.startsWith("image/"));
    const blob = await imageItem.getType(imageType);
    await loadImageFromBlob(blob);
  } catch (error) {
    console.error(error);
    setStatus("クリップボードの読込に失敗しました。ページを操作してから再試行してください。");
  }
});

copyButton.addEventListener("click", async () => {
  await copyCanvasToClipboard();
});

saveButton.addEventListener("click", async () => {
  try {
    const blob = await canvasToBlob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `annotated-${Date.now()}.png`;
    anchor.click();
    URL.revokeObjectURL(url);
    setStatus("PNGを保存しました。");
  } catch (error) {
    console.error(error);
    setStatus("保存に失敗しました。");
  }
});

undoButton.addEventListener("click", undo);

window.addEventListener("paste", async (event) => {
  const item = [...event.clipboardData.items].find((entry) => entry.type.startsWith("image/"));
  if (!item) {
    return;
  }

  event.preventDefault();
  await loadImageFromBlob(item.getAsFile());
});

window.addEventListener("keydown", (event) => {
  if (isTypingTarget(event.target)) {
    return;
  }

  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    undo();
    return;
  }

  if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "c") {
    event.preventDefault();
    copyCurrentImage();
    return;
  }

  if (!event.metaKey && !event.ctrlKey && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === "p") {
      setTool("pen");
      return;
    }

    if (key === "r") {
      setTool("rect");
      return;
    }

    if (key === "e") {
      setTool("ellipse");
      return;
    }
  }

  if (event.key === "[" || event.key === "{") {
    event.preventDefault();
    adjustBrushSize(-1);
    return;
  }

  if (event.key === "]" || event.key === "}") {
    event.preventDefault();
    adjustBrushSize(1);
  }
});

canvas.addEventListener("pointerdown", (event) => {
  if (!state.image) {
    return;
  }

  const point = getCanvasPoint(event);
  state.isDrawing = true;
  state.startPoint = point;
  state.penLastPoint = point;
  state.snapshotBeforeShape = ctx.getImageData(0, 0, canvas.width, canvas.height);
  canvas.setPointerCapture(event.pointerId);

  if (state.tool === "pen") {
    pushHistory();
    drawPenSegment(point, point);
  }
});

canvas.addEventListener("pointermove", (event) => {
  if (!state.isDrawing) {
    return;
  }

  const point = getCanvasPoint(event);
  if (state.tool === "pen") {
    drawPenSegment(state.penLastPoint, point);
    state.penLastPoint = point;
    return;
  }

  ctx.putImageData(state.snapshotBeforeShape, 0, 0);
  drawShapePreview(state.startPoint, point);
});

canvas.addEventListener("pointerup", (event) => {
  finishDrawing(event);
});

canvas.addEventListener("pointercancel", (event) => {
  finishDrawing(event);
});

async function copyCanvasToClipboard() {
  if (!navigator.clipboard?.write || !window.ClipboardItem) {
    setStatus("このブラウザは画像のクリップボード書き込みに未対応です。");
    return;
  }

  try {
    const blob = await canvasToBlob();
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
    setStatus("画像をクリップボードにコピーしました。");
  } catch (error) {
    console.error(error);
    setStatus("コピーに失敗しました。ブラウザ権限を確認してください。");
  }
}

function finishDrawing(event) {
  if (!state.isDrawing) {
    return;
  }

  const point = getCanvasPoint(event);
  if (state.tool !== "pen") {
    pushHistory(state.snapshotBeforeShape);
    ctx.putImageData(state.snapshotBeforeShape, 0, 0);
    drawShapePreview(state.startPoint, point);
  }

  state.isDrawing = false;
  state.startPoint = null;
  state.snapshotBeforeShape = null;
  state.penLastPoint = null;
  updateUiState();
}

function drawPenSegment(from, to) {
  const color = getStrokeColor(to.x, to.y);
  ctx.save();
  applyStrokeStyle(color);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.restore();
}

function drawShapePreview(start, end) {
  const stroke = getStrokeColor((start.x + end.x) / 2, (start.y + end.y) / 2);
  const width = end.x - start.x;
  const height = end.y - start.y;

  ctx.save();
  applyStrokeStyle(stroke);
  ctx.beginPath();

  if (state.tool === "rect") {
    ctx.rect(start.x, start.y, width, height);
  } else {
    ctx.ellipse(
      start.x + width / 2,
      start.y + height / 2,
      Math.abs(width / 2),
      Math.abs(height / 2),
      0,
      0,
      Math.PI * 2,
    );
  }

  ctx.stroke();
  ctx.restore();
}

function undo() {
  if (!state.history.length) {
    return;
  }

  const previous = state.history.pop();
  ctx.putImageData(previous, 0, 0);
  setStatus("1つ前に戻しました。");
  updateUiState();
}

async function loadImageFromBlob(blob) {
  const objectUrl = URL.createObjectURL(blob);

  try {
    const image = await loadImage(objectUrl);
    state.image = image;
    canvas.width = image.naturalWidth || image.width;
    canvas.height = image.naturalHeight || image.height;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0);
    canvas.style.display = "block";
    state.history = [];
    updateUiState();
    setStatus(`画像を読み込みました: ${canvas.width} x ${canvas.height}`);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

function pushHistory(snapshot = null) {
  if (!state.image && !snapshot) {
    return;
  }

  const imageData = snapshot ?? ctx.getImageData(0, 0, canvas.width, canvas.height);
  state.history.push(cloneImageData(imageData));
  if (state.history.length > 30) {
    state.history.shift();
  }
}

function updateUiState() {
  const hasImage = Boolean(state.image);
  copyButton.disabled = !hasImage;
  saveButton.disabled = !hasImage;
  undoButton.disabled = !state.history.length;
}

function getCanvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  };
}

function getAdaptiveColor(x, y) {
  const px = Math.max(0, Math.min(canvas.width - 1, Math.round(x)));
  const py = Math.max(0, Math.min(canvas.height - 1, Math.round(y)));
  const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
  const { h, s, l } = rgbToHsl(r, g, b);

  // Complementary hue alone is not enough for gray areas, so we also push lightness away.
  const complementaryHue = (h + 180) % 360;
  const adjustedLightness = l > 50 ? 18 : 82;
  const adjustedSaturation = Math.max(55, s);
  return hslToHex(complementaryHue, adjustedSaturation, adjustedLightness);
}

function getStrokeColor(x, y) {
  if (autoColorToggle.checked) {
    return getAdaptiveColor(x, y);
  }

  return colorInput.value;
}

function applyStrokeStyle(color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Number(sizeInput.value);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = Number(opacityInput.value) / 100;
}

function rgbToHsl(r, g, b) {
  const nr = r / 255;
  const ng = g / 255;
  const nb = b / 255;
  const max = Math.max(nr, ng, nb);
  const min = Math.min(nr, ng, nb);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const delta = max - min;
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);

    switch (max) {
      case nr:
        h = (ng - nb) / delta + (ng < nb ? 6 : 0);
        break;
      case ng:
        h = (nb - nr) / delta + 2;
        break;
      default:
        h = (nr - ng) / delta + 4;
        break;
    }

    h *= 60;
  }

  return { h, s: s * 100, l: l * 100 };
}

function hslToHex(h, s, l) {
  s /= 100;
  l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) {
    [r, g, b] = [c, x, 0];
  } else if (h < 120) {
    [r, g, b] = [x, c, 0];
  } else if (h < 180) {
    [r, g, b] = [0, c, x];
  } else if (h < 240) {
    [r, g, b] = [0, x, c];
  } else if (h < 300) {
    [r, g, b] = [x, 0, c];
  } else {
    [r, g, b] = [c, 0, x];
  }

  const toHex = (value) => Math.round((value + m) * 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function canvasToBlob() {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Canvas export failed"));
      }
    }, "image/png");
  });
}

function cloneImageData(imageData) {
  return new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
}

function renderPalette() {
  palette.innerHTML = "";
  paletteColors.forEach((hex) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "palette-button";
    button.style.setProperty("--swatch", hex);
    button.dataset.color = hex.toLowerCase();
    button.title = hex;
    button.setAttribute("aria-label", `色 ${hex}`);
    button.addEventListener("click", () => {
      colorInput.value = hex;
      autoColorToggle.checked = false;
      syncPaletteSelection(hex);
      setStatus(`線の色を ${hex} に変更しました。`);
    });
    palette.append(button);
  });

  syncPaletteSelection(colorInput.value);
}

function syncPaletteSelection(value) {
  const normalized = value.toLowerCase();
  const buttons = [...palette.querySelectorAll(".palette-button")];
  buttons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.color === normalized);
  });
}

function setTool(tool, options = {}) {
  state.tool = tool;
  toolButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.tool === tool);
  });
  if (!options.silent) {
    const label = tool === "pen" ? "ペン" : tool === "rect" ? "四角" : "楕円";
    setStatus(`ツールを ${label} に切り替えました。`);
  }
}

function adjustBrushSize(direction) {
  const next = Math.max(1, Math.min(40, Number(sizeInput.value) + direction));
  if (next === Number(sizeInput.value)) {
    return;
  }

  sizeInput.value = String(next);
  sizeLabel.textContent = `${next}px`;
  setStatus(`線の太さを ${next}px に変更しました。`);
}

function isTypingTarget(target) {
  return target instanceof HTMLElement && (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.isContentEditable
  );
}

async function copyCurrentImage() {
  if (copyButton.disabled) {
    setStatus("コピーできる画像がありません。");
    return;
  }

  await copyCanvasToClipboard();
}

function setStatus(message) {
  status.textContent = message;
}

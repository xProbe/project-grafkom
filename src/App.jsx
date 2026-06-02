import { useState, useRef, useEffect } from 'react';
import {
  bresenhamLine,
  midpointCircle,
  midpointEllipse,
  identityMatrix,
  translationMatrix,
  rotationMatrix,
  scalingMatrix,
  multiplyMatrices,
  applyMatrixToPoint,
  shearingMatrix,
  reflectionMatrix
} from './mathUtils';

// --- HELPER UNTUK MENDAPATKAN PIKSEL DARI BENTUK GEOMETRI ---
const getShapePixels = (shape) => {
  let points = [];
  if (shape.type === 'line') {
    points = bresenhamLine(shape.x1, shape.y1, shape.x2, shape.y2);
  } else if (shape.type === 'circle') {
    points = midpointCircle(shape.xc, shape.yc, shape.r);
  } else if (shape.type === 'ellipse') {
    points = midpointEllipse(shape.xc, shape.yc, shape.rx, shape.ry);
  } else if (shape.type === 'polygon') {
    const v = shape.vertices;
    if (v && v.length > 0) {
      if (v.length === 1) {
        points.push(v[0]);
      } else {
        for (let i = 0; i < v.length; i++) {
          const p1 = v[i];
          const p2 = v[(i + 1) % v.length];
          if (i < v.length - 1 || shape.closed) {
            points = points.concat(bresenhamLine(p1.x, p1.y, p2.x, p2.y));
          }
        }
      }
    }
  } else if (shape.type === 'points') {
    return [...shape.points];
  }

  // Terapkan ketebalan garis (thickness offsets)
  const thickPoints = [];
  const thickness = shape.thickness || 1;
  const offset = Math.floor(thickness / 2);
  const seen = new Set();

  points.forEach(pt => {
    for (let dx = -offset; dx <= offset; dx++) {
      for (let dy = -offset; dy <= offset; dy++) {
        const px = Math.round(pt.x + dx);
        const py = Math.round(pt.y + dy);
        const key = `${px},${py}`;
        if (!seen.has(key)) {
          seen.add(key);
          thickPoints.push({ x: px, y: py });
        }
      }
    }
  });

  return thickPoints;
};

// --- HELPER BFS UNTUK MEMECAH KUMPULAN PIKSEL MENJADI OBJEK TERPISAH (CONNECTED COMPONENTS) ---
const splitPointsIntoComponents = (points) => {
  const pointMap = new Map();
  points.forEach(pt => {
    pointMap.set(`${pt.x},${pt.y}`, pt);
  });

  const components = [];

  while (pointMap.size > 0) {
    const startKey = pointMap.keys().next().value;
    const startPt = pointMap.get(startKey);
    pointMap.delete(startKey);

    const queue = [startPt];
    const comp = [];

    while (queue.length > 0) {
      const curr = queue.shift();
      comp.push(curr);

      // Cek 8-tetangga terdekat (8-connectivity)
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (dx === 0 && dy === 0) continue;
          const nx = curr.x + dx;
          const ny = curr.y + dy;
          const key = `${nx},${ny}`;
          if (pointMap.has(key)) {
            queue.push(pointMap.get(key));
            pointMap.delete(key);
          }
        }
      }
    }
    components.push(comp);
  }

  return components;
};

// --- GEOMETRIC SHAPE TRANSFORMATION (APPLIES 3X3 HOMOGENEOUS MATRIX) ---
function transformShape(shape, M) {
  const clone = JSON.parse(JSON.stringify(shape));
  if (shape.type === 'line') {
    const p1 = applyMatrixToPoint(M, shape.x1, shape.y1);
    const p2 = applyMatrixToPoint(M, shape.x2, shape.y2);
    clone.x1 = Math.round(p1.x);
    clone.y1 = Math.round(p1.y);
    clone.x2 = Math.round(p2.x);
    clone.y2 = Math.round(p2.y);
  } else if (shape.type === 'circle') {
    const pc = applyMatrixToPoint(M, shape.xc, shape.yc);
    clone.xc = Math.round(pc.x);
    clone.yc = Math.round(pc.y);
    const pr = applyMatrixToPoint(M, shape.xc + shape.r, shape.yc);
    clone.r = Math.round(Math.hypot(pr.x - pc.x, pr.y - pc.y));
  } else if (shape.type === 'ellipse') {
    const pc = applyMatrixToPoint(M, shape.xc, shape.yc);
    clone.xc = Math.round(pc.x);
    clone.yc = Math.round(pc.y);
    const prx = applyMatrixToPoint(M, shape.xc + shape.rx, shape.yc);
    const pry = applyMatrixToPoint(M, shape.xc, shape.yc + shape.ry);
    clone.rx = Math.round(Math.hypot(prx.x - pc.x, prx.y - pc.y));
    clone.ry = Math.round(Math.hypot(pry.x - pc.x, pry.y - pc.y));
  } else if (shape.type === 'polygon' || shape.type === 'eraser') {
    clone.vertices = shape.vertices.map(v => {
      const pv = applyMatrixToPoint(M, v.x, v.y);
      return { x: Math.round(pv.x), y: Math.round(pv.y) };
    });
  } else if (shape.type === 'points') {
    clone.points = shape.points.map(v => {
      const pv = applyMatrixToPoint(M, v.x, v.y);
      return { x: Math.round(pv.x), y: Math.round(pv.y) };
    });
  }
  return clone;
}

// --- FLOOD FILL BFS ON 32-BIT Uint32Array BUFFER (WITH HATCH/ARSIR PATTERNS) ---
const run32FloodFill = (buf32, startX, startY, fillColorUint, w, h, scale, cols, rows, hatchStyle) => {
  const getVal = (gx, gy) => buf32[(gy * scale) * w + (gx * scale)];
  const setVal = (gx, gy, val) => {
    let shouldPaint = true;
    if (hatchStyle === 'diagonal') {
      shouldPaint = (gx + gy) % 4 === 0;
    } else if (hatchStyle === 'horizontal') {
      shouldPaint = gy % 4 === 0;
    } else if (hatchStyle === 'vertical') {
      shouldPaint = gx % 4 === 0;
    } else if (hatchStyle === 'cross') {
      shouldPaint = (gx + gy) % 4 === 0 || (gx - gy) % 4 === 0;
    }

    if (shouldPaint) {
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          buf32[(gy * scale + dy) * w + (gx * scale + dx)] = val;
        }
      }
    }
  };

  const targetVal = getVal(startX, startY);
  if (targetVal === fillColorUint) return;

  const queue = [startY * cols + startX];
  const visited = new Uint8Array(cols * rows);
  visited[startY * cols + startX] = 1;

  while (queue.length > 0) {
    const idx = queue.shift();
    const cx = idx % cols;
    const cy = Math.floor(idx / cols);

    setVal(cx, cy, fillColorUint);

    const dirs = [
      [cx + 1, cy], [cx - 1, cy],
      [cx, cy + 1], [cx, cy - 1]
    ];

    for (const [nx, ny] of dirs) {
      if (nx >= 0 && nx < cols && ny >= 0 && ny < rows) {
        const nIdx = ny * cols + nx;
        if (visited[nIdx] === 0) {
          visited[nIdx] = 1;
          if (getVal(nx, ny) === targetVal) {
            queue.push(nIdx);
          }
        }
      }
    }
  }
};

// --- BOUNDARY FILL BFS ON 32-BIT Uint32Array BUFFER (WITH HATCH/ARSIR PATTERNS) ---
const run32BoundaryFill = (buf32, startX, startY, fillColorUint, boundaryColorUint, w, h, scale, cols, rows, hatchStyle) => {
  const getVal = (gx, gy) => buf32[(gy * scale) * w + (gx * scale)];
  const setVal = (gx, gy, val) => {
    let shouldPaint = true;
    if (hatchStyle === 'diagonal') {
      shouldPaint = (gx + gy) % 4 === 0;
    } else if (hatchStyle === 'horizontal') {
      shouldPaint = gy % 4 === 0;
    } else if (hatchStyle === 'vertical') {
      shouldPaint = gx % 4 === 0;
    } else if (hatchStyle === 'cross') {
      shouldPaint = (gx + gy) % 4 === 0 || (gx - gy) % 4 === 0;
    }

    if (shouldPaint) {
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          buf32[(gy * scale + dy) * w + (gx * scale + dx)] = val;
        }
      }
    }
  };

  const currentVal = getVal(startX, startY);
  if (currentVal === boundaryColorUint || currentVal === fillColorUint) return;

  const queue = [startY * cols + startX];
  const visited = new Uint8Array(cols * rows);
  visited[startY * cols + startX] = 1;

  while (queue.length > 0) {
    const idx = queue.shift();
    const cx = idx % cols;
    const cy = Math.floor(idx / cols);

    setVal(cx, cy, fillColorUint);

    const dirs = [
      [cx + 1, cy], [cx - 1, cy],
      [cx, cy + 1], [cx, cy - 1]
    ];

    for (const [nx, ny] of dirs) {
      if (nx >= 0 && nx < cols && ny >= 0 && ny < rows) {
        const nIdx = ny * cols + nx;
        if (visited[nIdx] === 0) {
          visited[nIdx] = 1;
          const color = getVal(nx, ny);
          if (color !== boundaryColorUint && color !== fillColorUint) {
            queue.push(nIdx);
          }
        }
      }
    }
  }
};

const COLOR_PRESETS = [
  '#8b5cf6', // Canva Purple
  '#6366f1', // Indigo
  '#10b981', // Emerald
  '#3b82f6', // Blue
  '#f59e0b', // Amber
  '#f43f5e', // Rose
  '#000000', // Black
  '#64748b', // Slate Gray
  '#ffffff', // White
];

const RESOLUTIONS = [
  { name: 'SD (640x480)', w: 640, h: 480 },
  { name: 'SVGA (800x600)', w: 800, h: 600 },
  { name: 'XGA (1024x768)', w: 1024, h: 768 },
  { name: 'HD (1280x720)', w: 1280, h: 720 },
];

let globalCounter = 0;
function generateId(prefix = 'shape') {
  globalCounter++;
  return `${prefix}-${Date.now()}-${globalCounter}`;
}

export default function App() {
  // --- KANVAS RESOLUSI & VIEWPORT ---
  const [canvasWidth, setCanvasWidth] = useState(800);
  const [canvasHeight, setCanvasHeight] = useState(600);
  const [gridScale, setGridScale] = useState(1);
  const [showGridLines, setShowGridLines] = useState(true);
  const [canvasTheme, setCanvasTheme] = useState('transparent'); // light | dark | transparent
  const [sketchyMode, setSketchyMode] = useState(false);
  const [gridSnap, setGridSnap] = useState(false);

  // --- ATRIBUT PRIMITIF & KANVAS ---
  const [activeTool, setActiveTool] = useState('line-bresenham');
  const [strokeColor, setStrokeColor] = useState('#8b5cf6');
  const [lineWidth, setLineWidth] = useState(3);
  const [lineType, setLineType] = useState('solid'); // solid | dashed | dotted
  const [grayscaleAmount, setGrayscaleAmount] = useState(0);

  // --- ARSIR (HATCH STYLE) UNTUK FILL ---
  const [hatchStyle, setHatchStyle] = useState('solid'); // solid | diagonal | horizontal | vertical | cross
  const [fillColor, setFillColor] = useState('none'); // none | hex color
  const [fillStyle, setFillStyle] = useState('solid'); // solid | diagonal | horizontal | vertical | cross

  // --- TRANSFORMAASI MANUAL & SHEAR ---
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);
  const [rotationAngle, setRotationAngle] = useState(0);
  const [sx, setSx] = useState(1);
  const [sy, setSy] = useState(1);
  const [shx, setShx] = useState(0);
  const [shy, setShy] = useState(0);
  const [pivotMode, setPivotMode] = useState('center'); // center | origin | custom
  const [customPivotX, setCustomPivotX] = useState(0);
  const [customPivotY, setCustomPivotY] = useState(0);

  // --- PENCERMINAN (REFLECTION PREVIEW) ---
  const [reflectionAxis, setReflectionAxis] = useState('x'); // x | y | origin
  const [showReflectionPreview, setShowReflectionPreview] = useState(false);

  // --- ENGINE ANIMASI ---
  const [isPlaying, setIsPlaying] = useState(false);
  const [animationType, setAnimationType] = useState('rotate');
  const [animationSpeed, setAnimationSpeed] = useState(2);

  // --- DAFTAR LAYER SHAPES & HISTORY ---
  const [shapes, setShapes] = useState([
    {
      id: 'default-line-1',
      name: 'Garis Bresenham',
      type: 'line',
      x1: 100, y1: 100, x2: 300, y2: 300,
      color: '#8b5cf6', thickness: 3, lineType: 'solid',
      visible: true, locked: false
    },
    {
      id: 'default-circle-1',
      name: 'Lingkaran Midpoint',
      type: 'circle',
      xc: 500, yc: 200, r: 80,
      color: '#10b981', thickness: 2, lineType: 'dashed',
      visible: true, locked: false
    },
    {
      id: 'default-rect-1',
      name: 'Kotak Geometri',
      type: 'polygon',
      vertices: [{ x: 150, y: 350 }, { x: 350, y: 350 }, { x: 350, y: 500 }, { x: 150, y: 500 }],
      closed: true,
      color: '#3b82f6', thickness: 3, lineType: 'solid',
      visible: true, locked: false
    },
    {
      id: 'default-fill-1',
      name: 'Arsir Diagonal Kotak',
      type: 'flood',
      x: 250, y: 425,
      color: '#3b82f6',
      hatchStyle: 'diagonal',
      visible: true, locked: false
    },
    {
      id: 'default-star-1',
      name: 'Bintang 5 Titik',
      type: 'polygon',
      vertices: [{ x: 550, y: 355 }, { x: 566, y: 402 }, { x: 617, y: 403 }, { x: 577, y: 434 }, { x: 591, y: 482 }, { x: 550, y: 453 }, { x: 509, y: 482 }, { x: 523, y: 434 }, { x: 483, y: 403 }, { x: 534, y: 402 }],
      closed: true,
      color: '#f59e0b', thickness: 2, lineType: 'solid',
      visible: true, locked: false
    }
  ]);
  const [polyLength, setPolyLength] = useState(0);
  const [selectedShapeId, setSelectedShapeId] = useState(null);
  const [selectedShapeIds, setSelectedShapeIds] = useState([]);
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);

  // --- TAB DOKUMEN ---
  const [activeDocTab, setActiveDocTab] = useState('line');

  // --- REFS UNTUK PERFORMANCE BYPASS ---
  const canvasRef = useRef(null);
  const shapesRef = useRef(shapes);
  const activeToolRef = useRef(activeTool);
  const strokeColorRef = useRef(strokeColor);
  const lineWidthRef = useRef(lineWidth);
  const lineTypeRef = useRef(lineType);
  const fillColorRef = useRef(fillColor);
  const fillStyleRef = useRef(fillStyle);
  const grayscaleAmountRef = useRef(grayscaleAmount);
  const canvasThemeRef = useRef(canvasTheme);
  const sketchyModeRef = useRef(sketchyMode);
  const gridSnapRef = useRef(gridSnap);
  const selectedShapeIdRef = useRef(selectedShapeId);
  const selectedShapeIdsRef = useRef([]);
  const dragStartShapeStatesRef = useRef({});
  const dragStartGroupBBoxRef = useRef(null);
  const canvasWidthRef = useRef(canvasWidth);
  const canvasHeightRef = useRef(canvasHeight);
  const gridScaleRef = useRef(gridScale);

  // Mouse coordinate and drag vectors
  const isDrawingRef = useRef(false);
  const startPosRef = useRef({ x: 0, y: 0 });
  const currentPosRef = useRef({ x: 0, y: 0 });
  const polyVerticesRef = useRef([]);

  // Shape drag-to-move
  const draggedShapeRef = useRef(null);
  const dragStartGridPosRef = useRef({ x: 0, y: 0 });
  const dragStartShapeStateRef = useRef(null);

  // Handle drag-to-resize & drag-to-rotate (Canva style)
  const activeHandleRef = useRef(null);
  const dragStartAngleRef = useRef(0);

  // Area selection refs
  const isSelectingAreaRef = useRef(false);
  const selectAreaStartRef = useRef({ x: 0, y: 0 });
  const selectAreaCurrentRef = useRef({ x: 0, y: 0 });

  // Sync state ke Ref
  useEffect(() => { shapesRef.current = shapes; }, [shapes]);
  useEffect(() => { activeToolRef.current = activeTool; }, [activeTool]);
  useEffect(() => { strokeColorRef.current = strokeColor; }, [strokeColor]);
  useEffect(() => { lineWidthRef.current = lineWidth; }, [lineWidth]);
  useEffect(() => { lineTypeRef.current = lineType; }, [lineType]);
  useEffect(() => { fillColorRef.current = fillColor; }, [fillColor]);
  useEffect(() => { fillStyleRef.current = fillStyle; }, [fillStyle]);
  useEffect(() => { grayscaleAmountRef.current = grayscaleAmount; }, [grayscaleAmount]);
  useEffect(() => { canvasThemeRef.current = canvasTheme; }, [canvasTheme]);
  useEffect(() => { sketchyModeRef.current = sketchyMode; }, [sketchyMode]);
  useEffect(() => { gridSnapRef.current = gridSnap; }, [gridSnap]);
  useEffect(() => { selectedShapeIdRef.current = selectedShapeId; }, [selectedShapeId]);
  useEffect(() => { selectedShapeIdsRef.current = selectedShapeIds; }, [selectedShapeIds]);

  const changeSelection = (ids) => {
    setSelectedShapeIds(ids);
    setSelectedShapeId(ids[0] || null);
    if (ids.length > 0) {
      const primary = shapesRef.current.find(s => s.id === ids[0]);
      if (primary) {
        if (primary.color) setStrokeColor(primary.color);
        if (primary.thickness) setLineWidth(primary.thickness);
        if (primary.lineType) setLineType(primary.lineType);
        if (primary.fillColor !== undefined) setFillColor(primary.fillColor);
        if (primary.fillStyle !== undefined) setFillStyle(primary.fillStyle);
      }
    }
  };

  const updateSelectedShapesProperty = (key, value) => {
    const ids = selectedShapeIdsRef.current;
    if (ids.length > 0) {
      const updated = shapesRef.current.map(s => {
        if (ids.includes(s.id) && !s.locked) {
          return { ...s, [key]: value };
        }
        return s;
      });
      pushState(updated);
      shapesRef.current = updated;
      renderCanvasDirectly();
    }
  };

  const changeStrokeColor = (color) => {
    setStrokeColor(color);
    updateSelectedShapesProperty('color', color);
  };

  const changeLineWidth = (width) => {
    setLineWidth(width);
    updateSelectedShapesProperty('thickness', width);
  };

  const changeLineType = (type) => {
    setLineType(type);
    updateSelectedShapesProperty('lineType', type);
  };

  const changeFillColor = (color) => {
    setFillColor(color);
    updateSelectedShapesProperty('fillColor', color);
  };

  const changeFillStyle = (style) => {
    setFillStyle(style);
    updateSelectedShapesProperty('fillStyle', style);
  };

  useEffect(() => { canvasWidthRef.current = canvasWidth; }, [canvasWidth]);
  useEffect(() => { canvasHeightRef.current = canvasHeight; }, [canvasHeight]);
  useEffect(() => { gridScaleRef.current = gridScale; }, [gridScale]);

  const cols = Math.floor(canvasWidth / gridScale);
  const rows = Math.floor(canvasHeight / gridScale);

  // --- UNDO / REDO ---
  const pushState = (newShapes) => {
    setUndoStack(prev => [...prev, shapes]);
    setRedoStack([]);
    setShapes(newShapes);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack(prevStack => prevStack.slice(0, -1));
    setRedoStack(prevStack => [...prevStack, shapes]);
    setShapes(prev);
    changeSelection([]);
  };
 
  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack(prevStack => prevStack.slice(0, -1));
    setUndoStack(prevStack => [...prevStack, shapes]);
    setShapes(next);
    changeSelection([]);
  };
 
  const handleClear = () => {
    pushState([]);
    polyVerticesRef.current = [];
    setPolyLength(0);
    changeSelection([]);
  };

  // --- COLOR CONVERTERS ---
  const hexToRgb = (hex) => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
      r: parseInt(result[1], 16),
      g: parseInt(result[2], 16),
      b: parseInt(result[3], 16)
    } : { r: 0, g: 0, b: 0 };
  };

  const rgbToHex = (r, g, b) => {
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  };

  const hexToUint32 = (hex, alpha = 255) => {
    const { r, g, b } = hexToRgb(hex);
    return (alpha << 24) | (b << 16) | (g << 8) | r;
  };

  const getProcessedColorUint = (hexColor) => {
    const grayAmt = grayscaleAmountRef.current;
    let finalColor = hexColor;

    if (grayAmt > 0) {
      const { r, g, b } = hexToRgb(hexColor);
      const gray = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      const factor = grayAmt / 100;
      const fr = Math.round(r + (gray - r) * factor);
      const fg = Math.round(g + (gray - g) * factor);
      const fb = Math.round(b + (gray - b) * factor);
      finalColor = rgbToHex(fr, fg, fb);
    }
    return hexToUint32(finalColor);
  };

  // --- BOUNDING BOX & INTERACTIVE SELECT HANDLES ---
  const getShapeBoundingBox = (shape) => {
    if (shape.type === 'line') {
      return {
        x1: Math.min(shape.x1, shape.x2), y1: Math.min(shape.y1, shape.y2),
        x2: Math.max(shape.x1, shape.x2), y2: Math.max(shape.y1, shape.y2)
      };
    } else if (shape.type === 'circle') {
      return {
        x1: shape.xc - shape.r, y1: shape.yc - shape.r,
        x2: shape.xc + shape.r, y2: shape.yc + shape.r
      };
    } else if (shape.type === 'ellipse') {
      return {
        x1: shape.xc - shape.rx, y1: shape.yc - shape.ry,
        x2: shape.xc + shape.rx, y2: shape.yc + shape.ry
      };
    } else if (shape.type === 'polygon' || shape.type === 'eraser') {
      if (!shape.vertices || shape.vertices.length === 0) return null;
      const xs = shape.vertices.map(v => v.x);
      const ys = shape.vertices.map(v => v.y);
      return {
        x1: Math.min(...xs), y1: Math.min(...ys),
        x2: Math.max(...xs), y2: Math.max(...ys)
      };
    } else if (shape.type === 'points') {
      if (!shape.points || shape.points.length === 0) return null;
      const xs = shape.points.map(v => v.x);
      const ys = shape.points.map(v => v.y);
      return {
        x1: Math.min(...xs), y1: Math.min(...ys),
        x2: Math.max(...xs), y2: Math.max(...ys)
      };
    }
    return null;
  };

  const getSelectedGroupBoundingBox = () => {
    const ids = selectedShapeIds;
    if (ids.length === 0) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let found = false;
    ids.forEach(id => {
      const shape = shapes.find(s => s.id === id);
      if (shape && shape.visible) {
        const bbox = getShapeBoundingBox(shape);
        if (bbox) {
          minX = Math.min(minX, bbox.x1);
          minY = Math.min(minY, bbox.y1);
          maxX = Math.max(maxX, bbox.x2);
          maxY = Math.max(maxY, bbox.y2);
          found = true;
        }
      }
    });
    if (!found) return null;
    return { x1: minX, y1: minY, x2: maxX, y2: maxY };
  };

  const getSelectionHandles = () => {
    const bbox = getSelectedGroupBoundingBox();
    if (!bbox) return [];
    const list = [];
    
    // Rotate handle
    const xc = Math.round((bbox.x1 + bbox.x2) / 2);
    list.push({ type: 'rotate_handle', x: xc, y: bbox.y1 - 5, isRotate: true });

    // Scale handles (corners)
    list.push({ type: 'scale_tl', x: bbox.x1, y: bbox.y1, isScale: true });
    list.push({ type: 'scale_tr', x: bbox.x2, y: bbox.y1, isScale: true });
    list.push({ type: 'scale_bl', x: bbox.x1, y: bbox.y2, isScale: true });
    list.push({ type: 'scale_br', x: bbox.x2, y: bbox.y2, isScale: true });

    return list;
  };

  const getPivotPoint = (shape) => {
    if (pivotMode === 'origin') {
      return { x: 0, y: 0 };
    }
    if (pivotMode === 'custom') {
      return { x: customPivotX, y: customPivotY };
    }
    const bbox = getShapeBoundingBox(shape);
    if (!bbox) return { x: 0, y: 0 };
    return {
      x: Math.round((bbox.x1 + bbox.x2) / 2),
      y: Math.round((bbox.y1 + bbox.y2) / 2)
    };
  };

  const getShapeHandles = (shape) => {
    const list = [];
    const bbox = getShapeBoundingBox(shape);

    if (bbox) {
      const xc = Math.round((bbox.x1 + bbox.x2) / 2);
      list.push({ type: 'rotate_handle', x: xc, y: bbox.y1 - 5, isRotate: true });
    }

    if (shape.type === 'line') {
      list.push({ type: 'x1_y1', x: shape.x1, y: shape.y1 });
      list.push({ type: 'x2_y2', x: shape.x2, y: shape.y2 });
    } else if (shape.type === 'circle') {
      list.push({ type: 'xc_yc', x: shape.xc, y: shape.yc, isCenter: true });
      list.push({ type: 'r_handle', x: shape.xc + shape.r, y: shape.yc });
    } else if (shape.type === 'ellipse') {
      list.push({ type: 'xc_yc', x: shape.xc, y: shape.yc, isCenter: true });
      list.push({ type: 'rx_handle', x: shape.xc + shape.rx, y: shape.yc });
      list.push({ type: 'ry_handle', x: shape.xc, y: shape.yc - shape.ry });
    } else if (shape.type === 'polygon' || shape.type === 'eraser') {
      shape.vertices.forEach((pt, idx) => {
        list.push({ type: `vertex_${idx}`, x: pt.x, y: pt.y, idx });
      });
    }
    return list;
  };

  // --- METODE MATRIKS PENCERMINAN (REFLECTION) ---
  const getReflectionMatrix = (shape, axis) => {
    const canvasCenter = { x: Math.floor(cols / 2), y: Math.floor(rows / 2) };
    // Lakukan pencerminan terhadap Pusat Kanvas (atau center shape agar nampak previewnya di seberang)
    const px = canvasCenter.x;
    const py = canvasCenter.y;

    const tToOrigin = translationMatrix(-px, -py);
    const tBack = translationMatrix(px, py);

    // axis === 'x': Mirror vertikal (sumbu X, Y dibalik), axis === 'y': Mirror horizontal (sumbu Y, X dibalik)
    const refX = axis === 'x';
    const refY = axis === 'y' || axis === 'origin';
    const ref = reflectionMatrix(refX, refY);

    return multiplyMatrices(tBack, multiplyMatrices(ref, tToOrigin));
  };

  const handleConfirmReflection = () => {
    const target = shapes.find(s => s.id === selectedShapeId);
    if (!target) return;

    const matrix = getReflectionMatrix(target, reflectionAxis);
    const reflected = transformShape(target, matrix);
    reflected.id = generateId('shape');
    reflected.name = `${target.name} (Cermin Sumbu ${reflectionAxis.toUpperCase()})`;

    pushState([...shapes, reflected]);
    changeSelection([reflected.id]);
    setShowReflectionPreview(false);
  };

  // --- HARDWARE-ACCELERATED RASTERIZER ENGINE (32-BIT BUFFER DRAWING) ---
  const renderCanvasDirectly = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const theme = canvasThemeRef.current;
    const scale = gridScaleRef.current;
    const w = canvasWidthRef.current;
    const h = canvasHeightRef.current;
    const localCols = Math.floor(w / scale);
    const localRows = Math.floor(h / scale);

    // 1. Buat ImageData Buffer & Uint32Array View
    const imgData = ctx.createImageData(w, h);
    const buf32 = new Uint32Array(imgData.data.buffer);

    let bgInt = 0xffffffff; 
    if (theme === 'dark') bgInt = 0xff160f0c; 

    if (theme === 'transparent') {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const isEven = (Math.floor(x / 16) + Math.floor(y / 16)) % 2 === 0;
          buf32[y * w + x] = isEven ? 0xffeaeaea : 0xffffffff;
        }
      }
    } else {
      buf32.fill(bgInt);
    }

    const plot32 = (gx, gy, colorInt) => {
      if (gx >= 0 && gx < localCols && gy >= 0 && gy < localRows) {
        if (scale === 1) {
          buf32[gy * w + gx] = colorInt;
        } else {
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              buf32[(gy * scale + dy) * w + (gx * scale + dx)] = colorInt;
            }
          }
        }
      }
    };

    const rasterizeObject = (shape, customColor = null, customLineType = null) => {
      let points = [];
      let colorInt = customColor !== null ? customColor : getProcessedColorUint(shape.color);
      const isSketchy = sketchyModeRef.current;

      if (shape.type === 'eraser') {
        const theme = canvasThemeRef.current;
        if (theme === 'dark') colorInt = 0xff160f0c;
        else if (theme === 'light') colorInt = 0xffffffff;
        else colorInt = null; // flag to compute checkerboard per pixel inside plot loop
      }

      if (shape.type === 'line') {
        points = bresenhamLine(shape.x1, shape.y1, shape.x2, shape.y2);
      } else if (shape.type === 'circle') {
        points = midpointCircle(shape.xc, shape.yc, shape.r);
      } else if (shape.type === 'ellipse') {
        points = midpointEllipse(shape.xc, shape.yc, shape.rx, shape.ry);
      } else if (shape.type === 'polygon' || shape.type === 'eraser') {
        const v = shape.vertices;
        if (v && v.length > 0) {
          if (v.length === 1) {
            points.push(v[0]);
          } else {
            for (let i = 0; i < v.length; i++) {
              const p1 = v[i];
              const p2 = v[(i + 1) % v.length];
              if (i < v.length - 1 || shape.closed) {
                points = points.concat(bresenhamLine(p1.x, p1.y, p2.x, p2.y));
              }
            }
          }
        }
      } else if (shape.type === 'points') {
        points = shape.points;
      }

      const thickness = shape.type === 'points' ? 1 : (shape.thickness || 1);
      const style = customLineType !== null ? customLineType : (shape.lineType || 'solid');

      const isClosed = shape.type === 'circle' || shape.type === 'ellipse' || (shape.type === 'polygon' && shape.closed);
      if (isClosed && shape.fillColor && shape.fillColor !== 'none') {
        const bbox = getShapeBoundingBox(shape);
        if (bbox) {
          const fillColorUint = getProcessedColorUint(shape.fillColor);
          const fStyle = shape.fillStyle || 'solid';

          const startX = Math.max(0, Math.floor(bbox.x1));
          const endX = Math.min(localCols - 1, Math.ceil(bbox.x2));
          const startY = Math.max(0, Math.floor(bbox.y1));
          const endY = Math.min(localRows - 1, Math.ceil(bbox.y2));

          for (let gy = startY; gy <= endY; gy++) {
            for (let gx = startX; gx <= endX; gx++) {
              let isInside = false;
              if (shape.type === 'circle') {
                isInside = Math.hypot(gx - shape.xc, gy - shape.yc) <= shape.r;
              } else if (shape.type === 'ellipse') {
                const dx = (gx - shape.xc) / shape.rx;
                const dy = (gy - shape.yc) / shape.ry;
                isInside = (dx * dx + dy * dy) <= 1.0;
              } else if (shape.type === 'polygon' && shape.closed) {
                // Ray-casting point-in-polygon containment test
                let inside = false;
                const v = shape.vertices;
                for (let k = 0, l = v.length - 1; k < v.length; l = k++) {
                  const xi = v[k].x, yi = v[k].y;
                  const xj = v[l].x, yj = v[l].y;
                  const intersect = ((yi > gy) !== (yj > gy))
                      && (gx < (xj - xi) * (gy - yi) / (yj - yi) + xi);
                  if (intersect) inside = !inside;
                }
                isInside = inside;
              }

              if (isInside) {
                let shouldPaint = true;
                if (fStyle === 'diagonal') {
                  shouldPaint = (gx + gy) % 4 === 0;
                } else if (fStyle === 'horizontal') {
                  shouldPaint = gy % 4 === 0;
                } else if (fStyle === 'vertical') {
                  shouldPaint = gx % 4 === 0;
                } else if (fStyle === 'cross') {
                  shouldPaint = (gx + gy) % 4 === 0 || (gx - gy) % 4 === 0;
                }

                if (shouldPaint) {
                  plot32(gx, gy, fillColorUint);
                }
              }
            }
          }
        }
      }

      points.forEach((pt, idx) => {
        if (style === 'dashed' && Math.floor(idx / 4) % 2 === 1) return;
        if (style === 'dotted' && idx % 4 !== 0) return;

        let rx = pt.x;
        let ry = pt.y;

        if (isSketchy) {
          const noise = Math.sin(idx * 0.7) * 0.52;
          rx += Math.round(noise);
          ry += Math.round(Math.cos(idx * 0.7) * 0.52);
        }

        const offset = Math.floor(thickness / 2);
        for (let dx = -offset; dx <= offset; dx++) {
          for (let dy = -offset; dy <= offset; dy++) {
            let pixelColor = colorInt;
            if (shape.type === 'eraser' && colorInt === null) {
              // checkerboard transparent background eraser color
              const tx = rx + dx;
              const ty = ry + dy;
              const px = tx * scale;
              const py = ty * scale;
              const isEven = (Math.floor(px / 16) + Math.floor(py / 16)) % 2 === 0;
              pixelColor = isEven ? 0xffeaeaea : 0xffffffff;
            }
            plot32(rx + dx, ry + dy, pixelColor);
          }
        }
      });
    };

    // A. Gambar seluruh shapes non-eraser
    shapesRef.current.forEach(shape => {
      if (shape.visible && shape.type !== 'flood' && shape.type !== 'boundary' && shape.type !== 'eraser') {
        rasterizeObject(shape);
      }
    });

    // B. Gambar seluruh eraser shapes agar menimpa shapes lain di bawahnya secara absolut
    shapesRef.current.forEach(shape => {
      if (shape.visible && shape.type === 'eraser') {
        rasterizeObject(shape);
      }
    });

    // B. Gambar preview drag-drawing aktif
    if (isDrawingRef.current && !activeHandleRef.current) {
      const tool = activeToolRef.current;
      const sColor = strokeColorRef.current;
      const sWidth = lineWidthRef.current;
      const sType = lineTypeRef.current;
      const start = startPosRef.current;
      const curr = currentPosRef.current;

      let previewShape = null;

      if (tool === 'line-bresenham') {
        previewShape = { type: 'line', x1: start.x, y1: start.y, x2: curr.x, y2: curr.y, color: sColor, thickness: sWidth, lineType: sType };
      } else if (tool === 'circle-midpoint') {
        const r = Math.round(Math.hypot(curr.x - start.x, curr.y - start.y));
        previewShape = { type: 'circle', xc: start.x, yc: start.y, r, color: sColor, thickness: sWidth, lineType: sType };
      } else if (tool === 'ellipse-midpoint') {
        const rx = Math.abs(curr.x - start.x);
        const ry = Math.abs(curr.y - start.y);
        previewShape = { type: 'ellipse', xc: start.x, yc: start.y, rx, ry, color: sColor, thickness: sWidth, lineType: sType };
      } else if (tool === 'pencil') {
        previewShape = { type: 'polygon', vertices: polyVerticesRef.current, closed: false, color: sColor, thickness: sWidth, lineType: sType };
      } else if (tool === 'eraser') {
        previewShape = { type: 'eraser', vertices: polyVerticesRef.current, closed: false, color: '#ffffff', thickness: 16, lineType: 'solid' };
      }

      if (previewShape) {
        rasterizeObject(previewShape);
      }
    }

    // Polygon preview
    if (activeToolRef.current === 'polygon' && polyVerticesRef.current.length > 0) {
      const list = isDrawingRef.current ? [...polyVerticesRef.current, currentPosRef.current] : polyVerticesRef.current;
      const previewShape = {
        type: 'polygon', vertices: list, closed: false,
        color: strokeColorRef.current, thickness: lineWidthRef.current, lineType: lineTypeRef.current
      };
      rasterizeObject(previewShape);
    }

    // C. Gambar PREVIEW PENCERMINAN (REFLECTION LIVE PREVIEW - Dotted/Orange)
    if (showReflectionPreview && selectedShapeIdRef.current !== null) {
      const target = shapesRef.current.find(s => s.id === selectedShapeIdRef.current);
      if (target && target.visible && target.type !== 'flood' && target.type !== 'boundary') {
        const matrix = getReflectionMatrix(target, reflectionAxis);
        const reflected = transformShape(target, matrix);
        // Gambar preview cermin dengan warna ORANGE (#f59e0b) dan garis DOTS
        rasterizeObject(reflected, hexToUint32('#f59e0b'), 'dotted');
      }
    }

    // D. Jalankan Flood Fills & Boundary Fills langsung pada 32-bit buffer (Mendukung Arsir / Hatching!)
    shapesRef.current.forEach(shape => {
      if (shape.visible) {
        const hStyle = shape.hatchStyle || 'solid';
        if (shape.type === 'flood') {
          run32FloodFill(buf32, shape.x, shape.y, getProcessedColorUint(shape.color), w, h, scale, localCols, localRows, hStyle);
        } else if (shape.type === 'boundary') {
          run32BoundaryFill(buf32, shape.x, shape.y, getProcessedColorUint(shape.color), getProcessedColorUint(shape.boundaryColor), w, h, scale, localCols, localRows, hStyle);
        }
      }
    });

    ctx.putImageData(imgData, 0, 0);

    // Draw selection area box if active
    if (isSelectingAreaRef.current) {
      const start = selectAreaStartRef.current;
      const curr = selectAreaCurrentRef.current;
      const px1 = Math.min(start.x, curr.x) * scale;
      const py1 = Math.min(start.y, curr.y) * scale;
      const px2 = Math.max(start.x, curr.x) * scale;
      const py2 = Math.max(start.y, curr.y) * scale;
      const pw = px2 - px1;
      const ph = py2 - py1;

      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(px1, py1, pw, ph);

      ctx.fillStyle = 'rgba(59, 130, 246, 0.15)';
      ctx.fillRect(px1, py1, pw, ph);
      ctx.setLineDash([]);
    }

    // Garis Grid
    if (showGridLines && scale >= 4) {
      ctx.strokeStyle = theme === 'dark' ? 'rgba(255, 255, 255, 0.05)' : 'rgba(100, 116, 139, 0.08)';
      ctx.lineWidth = 0.5;

      for (let c = 0; c <= localCols; c++) {
        ctx.beginPath(); ctx.moveTo(c * scale, 0); ctx.lineTo(c * scale, h); ctx.stroke();
      }
      for (let r = 0; r <= localRows; r++) {
        ctx.beginPath(); ctx.moveTo(0, r * scale); ctx.lineTo(w, r * scale); ctx.stroke();
      }
    }

    // 1. Bounding Box individual untuk semua objek terpilih
    selectedShapeIdsRef.current.forEach(sid => {
      const target = shapesRef.current.find(s => s.id === sid);
      if (target && target.visible) {
        const bbox = getShapeBoundingBox(target);
        if (bbox) {
          ctx.strokeStyle = 'rgba(139, 92, 246, 0.4)'; 
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);

          const pad = 4;
          const bx1 = bbox.x1 * scale - pad;
          const by1 = bbox.y1 * scale - pad;
          const bw = (bbox.x2 - bbox.x1) * scale + (pad * 2);
          const bh = (bbox.y2 - bbox.y1) * scale + (pad * 2);

          ctx.strokeRect(bx1, by1, bw, bh);
          ctx.setLineDash([]);
        }
      }
    });

    // 2. Bounding Box Kelompok & Handles (Rotate & Scale Corners)
    const groupBBox = getSelectedGroupBoundingBox();
    if (groupBBox) {
      // Draw outer group boundary
      ctx.strokeStyle = '#8b5cf6';
      ctx.lineWidth = 1.2;
      const pad = 6;
      const g_x1 = groupBBox.x1 * scale - pad;
      const g_y1 = groupBBox.y1 * scale - pad;
      const g_w = (groupBBox.x2 - groupBBox.x1) * scale + (pad * 2);
      const g_h = (groupBBox.y2 - groupBBox.y1) * scale + (pad * 2);
      ctx.strokeRect(g_x1, g_y1, g_w, g_h);

      // Connector line to rotate handle
      const rxc = Math.round((groupBBox.x1 + groupBBox.x2) / 2) * scale + scale/2;
      const r_hy = (groupBBox.y1 - 5) * scale + scale/2;
      ctx.beginPath();
      ctx.moveTo(rxc, g_y1);
      ctx.lineTo(rxc, r_hy);
      ctx.stroke();

      // Render selection handles
      const selHandles = getSelectionHandles();
      selHandles.forEach(h => {
        const hx = h.x * scale + scale / 2;
        const hy = h.y * scale + scale / 2;

        ctx.strokeStyle = '#8b5cf6';
        ctx.lineWidth = 1.5;
        if (h.isRotate) {
          ctx.fillStyle = '#8b5cf6';
        } else {
          ctx.fillStyle = '#ffffff'; 
        }

        ctx.beginPath();
        ctx.arc(hx, hy, h.isRotate ? 6 : 5, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      });
    }

    // 3. Handle spesifik objek jika hanya 1 objek terpilih
    if (selectedShapeIdsRef.current.length === 1) {
      const target = shapesRef.current.find(s => s.id === selectedShapeIdRef.current);
      if (target && target.visible && !target.locked) {
        const handles = getShapeHandles(target);
        handles.forEach(handle => {
          if (handle.type === 'rotate_handle') return;

          const hx = handle.x * scale + scale / 2;
          const hy = handle.y * scale + scale / 2;

          if (handle.isCenter) {
            ctx.fillStyle = '#f59e0b';
          } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
          }

          ctx.strokeStyle = '#8b5cf6';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.rect(hx - 4, hy - 4, 8, 8);
          ctx.fill();
          ctx.stroke();
        });
      }
    }
  };

  const handleDeleteShape = (id) => {
    const targetIds = selectedShapeIdsRef.current.includes(id) 
      ? selectedShapeIdsRef.current 
      : [id];

    const updated = shapesRef.current.filter(s => !targetIds.includes(s.id));
    pushState(updated);
    
    const remainingSelected = selectedShapeIdsRef.current.filter(sid => !targetIds.includes(sid));
    changeSelection(remainingSelected);
  };

  useEffect(() => {
    renderCanvasDirectly();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, canvasWidth, canvasHeight, gridScale, showGridLines, grayscaleAmount, selectedShapeId, pivotMode, customPivotX, customPivotY, showReflectionPreview, reflectionAxis, canvasTheme]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const tag = document.activeElement.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

        if (selectedShapeIdRef.current !== null) {
          handleDeleteShape(selectedShapeIdRef.current);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);



  // --- ENGINE ANIMASI ---
  useEffect(() => {
    if (!isPlaying) return;

    let animId;
    let t = 0;

    const loop = () => {
      t += 0.05 * animationSpeed;
      const speed = animationSpeed;

      shapesRef.current = shapesRef.current.map(shape => {
        if (selectedShapeIdRef.current !== null && shape.id !== selectedShapeIdRef.current) return shape;
        if (shape.locked) return shape;

        const pivot = getPivotPoint(shape);
        let matrix = identityMatrix();

        if (animationType === 'rotate') {
          const rot = rotationMatrix(1.8 * speed);
          matrix = multiplyMatrices(translationMatrix(pivot.x, pivot.y), 
                   multiplyMatrices(rot, translationMatrix(-pivot.x, -pivot.y)));
        } else if (animationType === 'orbit') {
          const canvasCenter = { x: Math.floor(cols / 2), y: Math.floor(rows / 2) };
          const rot = rotationMatrix(1.2 * speed);
          matrix = multiplyMatrices(translationMatrix(canvasCenter.x, canvasCenter.y), 
                   multiplyMatrices(rot, translationMatrix(-canvasCenter.x, -canvasCenter.y)));
        } else if (animationType === 'pulse') {
          const deltaFactor = 1 + 0.008 * Math.cos(t) * speed;
          const deltaSc = scalingMatrix(deltaFactor, deltaFactor);
          matrix = multiplyMatrices(translationMatrix(pivot.x, pivot.y), 
                   multiplyMatrices(deltaSc, translationMatrix(-pivot.x, -pivot.y)));
        } else if (animationType === 'bounce') {
          const dx = Math.sin(t) * speed * 0.6;
          const dy = Math.cos(t) * speed * 0.6;
          matrix = translationMatrix(dx, dy);
        }

        return transformShape(shape, matrix);
      });

      renderCanvasDirectly();
      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(animId);
      setShapes([...shapesRef.current]);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, animationType, animationSpeed]);

  // --- CANVA MOUSE INTERACTION ---
  const handleMouseDown = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const scale = gridScaleRef.current;
    let gx = Math.floor(mx / scale);
    let gy = Math.floor(my / scale);

    if (gridSnapRef.current) {
      gx = Math.round(gx / 2) * 2;
      gy = Math.round(gy / 2) * 2;
    }

    const tool = activeToolRef.current;
    const sColor = strokeColorRef.current;

    // 1. Fills w/ Hatch (Arsir) support
    if (tool === 'flood-fill') {
      const newFill = { 
        id: generateId('fill'), 
        name: `Flood Fill (${hatchStyle.toUpperCase()})`, 
        type: 'flood', x: gx, y: gy, 
        color: sColor, hatchStyle,
        visible: true, locked: false 
      };
      pushState([...shapes, newFill]);
      return;
    }

    if (tool === 'boundary-fill') {
      const newFill = { 
        id: generateId('boundary'), 
        name: `Boundary Fill (${hatchStyle.toUpperCase()})`, 
        type: 'boundary', x: gx, y: gy, 
        color: sColor, boundaryColor: sColor, hatchStyle,
        visible: true, locked: false 
      };
      pushState([...shapes, newFill]);
      return;
    }

    // 2. Select & Drag/Rotate
    if (tool === 'select') {
      const groupBBox = getSelectedGroupBoundingBox();
      if (groupBBox) {
        const selHandles = getSelectionHandles();
        const clickedSelHandle = selHandles.find(h => Math.hypot(h.x - gx, h.y - gy) <= 1.8);
        if (clickedSelHandle) {
          activeHandleRef.current = clickedSelHandle;
          draggedShapeRef.current = shapesRef.current.find(s => s.id === selectedShapeIdRef.current) || null;
          
          const states = {};
          selectedShapeIdsRef.current.forEach(id => {
            const s = shapesRef.current.find(shape => shape.id === id);
            if (s) {
              states[s.id] = JSON.parse(JSON.stringify(s));
            }
          });
          dragStartShapeStatesRef.current = states;
          dragStartGroupBBoxRef.current = groupBBox;

          if (clickedSelHandle.isRotate) {
            const pxc = Math.round((groupBBox.x1 + groupBBox.x2) / 2);
            const pyc = Math.round((groupBBox.y1 + groupBBox.y2) / 2);
            dragStartAngleRef.current = Math.atan2(gy - pyc, gx - pxc) * 180 / Math.PI;
          }

          isDrawingRef.current = true;
          return;
        }
      }

      if (selectedShapeIdsRef.current.length === 1) {
        const targetId = selectedShapeIdRef.current;
        const target = shapesRef.current.find(s => s.id === targetId);

        if (target && target.visible && !target.locked) {
          const handles = getShapeHandles(target);
          const specHandles = handles.filter(h => h.type !== 'rotate_handle');
          const clickedHandle = specHandles.find(h => Math.hypot(h.x - gx, h.y - gy) <= 1.8);
          if (clickedHandle) {
            activeHandleRef.current = clickedHandle;
            draggedShapeRef.current = target;
            dragStartShapeStateRef.current = JSON.parse(JSON.stringify(target));
            isDrawingRef.current = true;
            return;
          }
        }
      }

      let clickedShape = null;
      const selectTolerance = Math.max(1.5, 8 / scale);

      for (let i = shapesRef.current.length - 1; i >= 0; i--) {
        const shape = shapesRef.current[i];
        if (!shape.visible || shape.locked || shape.type === 'flood' || shape.type === 'boundary' || shape.type === 'eraser') continue;

        let points = [];
        if (shape.type === 'line') points = bresenhamLine(shape.x1, shape.y1, shape.x2, shape.y2);
        else if (shape.type === 'circle') points = midpointCircle(shape.xc, shape.yc, shape.r);
        else if (shape.type === 'ellipse') points = midpointEllipse(shape.xc, shape.yc, shape.rx, shape.ry);
        else if (shape.type === 'polygon') {
          for (let j = 0; j < shape.vertices.length; j++) {
            const p1 = shape.vertices[j];
            const p2 = shape.vertices[(j + 1) % shape.vertices.length];
            if (j < shape.vertices.length - 1 || shape.closed) {
              points = points.concat(bresenhamLine(p1.x, p1.y, p2.x, p2.y));
            }
          }
        } else if (shape.type === 'points') {
          points = shape.points;
        }

        // 1. Check outline proximity (with dynamic pixel-equivalent tolerance)
        let isFound = points.some(pt => Math.hypot(pt.x - gx, pt.y - gy) <= selectTolerance);

        // 2. Check inside closed shapes (containment hits)
        if (!isFound) {
          if (shape.type === 'circle') {
            isFound = Math.hypot(gx - shape.xc, gy - shape.yc) <= shape.r;
          } else if (shape.type === 'ellipse') {
            const dx = (gx - shape.xc) / shape.rx;
            const dy = (gy - shape.yc) / shape.ry;
            isFound = (dx * dx + dy * dy) <= 1.0;
          } else if (shape.type === 'polygon' && shape.closed) {
            // Ray-casting point-in-polygon containment test
            let inside = false;
            const v = shape.vertices;
            for (let k = 0, l = v.length - 1; k < v.length; l = k++) {
              const xi = v[k].x, yi = v[k].y;
              const xj = v[l].x, yj = v[l].y;
              const intersect = ((yi > gy) !== (yj > gy))
                  && (gx < (xj - xi) * (gy - yi) / (yj - yi) + xi);
              if (intersect) inside = !inside;
            }
            isFound = inside;
          }
        }

        if (isFound) {
          clickedShape = shape;
          break;
        }
      }

      if (clickedShape) {
        const isAlreadySelected = selectedShapeIdsRef.current.includes(clickedShape.id);
        let nextSelected;
        if (e.shiftKey) {
          if (isAlreadySelected) {
            nextSelected = selectedShapeIdsRef.current.filter(id => id !== clickedShape.id);
          } else {
            nextSelected = [...selectedShapeIdsRef.current, clickedShape.id];
          }
        } else {
          nextSelected = isAlreadySelected ? selectedShapeIdsRef.current : [clickedShape.id];
        }

        changeSelection(nextSelected);

        draggedShapeRef.current = clickedShape;
        dragStartGridPosRef.current = { x: gx, y: gy };
        
        // Simpan state awal untuk semua objek terpilih untuk pergeseran berkelompok
        const states = {};
        nextSelected.forEach(id => {
          const s = shapesRef.current.find(shape => shape.id === id);
          if (s) {
            states[s.id] = JSON.parse(JSON.stringify(s));
          }
        });
        dragStartShapeStatesRef.current = states;
        
        dragStartShapeStateRef.current = JSON.parse(JSON.stringify(clickedShape));
        isDrawingRef.current = true;
        renderCanvasDirectly();
      } else {
        if (!e.shiftKey) {
          changeSelection([]);
        }
        isSelectingAreaRef.current = true;
        selectAreaStartRef.current = { x: gx, y: gy };
        selectAreaCurrentRef.current = { x: gx, y: gy };
        isDrawingRef.current = true;
        renderCanvasDirectly();
      }
      return;
    }

    if (tool === 'pencil' || tool === 'eraser') {
      isDrawingRef.current = true;
      polyVerticesRef.current = [{ x: gx, y: gy }];
      setPolyLength(1);
      renderCanvasDirectly();
      return;
    }

    if (tool === 'polygon') {
      isDrawingRef.current = true;
      polyVerticesRef.current = [...polyVerticesRef.current, { x: gx, y: gy }];
      setPolyLength(polyVerticesRef.current.length);
      renderCanvasDirectly();
      return;
    }

    isDrawingRef.current = true;
    startPosRef.current = { x: gx, y: gy };
    currentPosRef.current = { x: gx, y: gy };
  };

  const handleMouseMove = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const scale = gridScaleRef.current;
    let gx = Math.floor(mx / scale);
    let gy = Math.floor(my / scale);

    if (gridSnapRef.current) {
      gx = Math.round(gx / 2) * 2;
      gy = Math.round(gy / 2) * 2;
    }

    const mouseLabel = document.getElementById('status-mouse-coords');
    if (mouseLabel) {
      mouseLabel.innerText = `X: ${gx}, Y: ${gy}`;
    }

    currentPosRef.current = { x: gx, y: gy };

    if (isDrawingRef.current) {
      if (isSelectingAreaRef.current) {
        selectAreaCurrentRef.current = { x: gx, y: gy };
        renderCanvasDirectly();
        return;
      }

      const activeHandle = activeHandleRef.current;
      const draggedShape = draggedShapeRef.current;
      const dragStartState = dragStartShapeStateRef.current;

      if (activeHandle) {
        if (activeHandle.type.startsWith('scale_')) {
          const startBBox = dragStartGroupBBoxRef.current;
          if (startBBox) {
            const w0 = startBBox.x2 - startBBox.x1;
            const h0 = startBBox.y2 - startBBox.y1;

            let px = startBBox.x1;
            let py = startBBox.y1;
            if (activeHandle.type === 'scale_br') {
              px = startBBox.x1; py = startBBox.y1;
            } else if (activeHandle.type === 'scale_tl') {
              px = startBBox.x2; py = startBBox.y2;
            } else if (activeHandle.type === 'scale_tr') {
              px = startBBox.x1; py = startBBox.y2;
            } else if (activeHandle.type === 'scale_bl') {
              px = startBBox.x2; py = startBBox.y1;
            }

            let sx = 1, sy = 1;
            if (w0 > 0) {
              if (activeHandle.type === 'scale_br') sx = (gx - px) / w0;
              else if (activeHandle.type === 'scale_tl') sx = (px - gx) / w0;
              else if (activeHandle.type === 'scale_tr') sx = (gx - px) / w0;
              else if (activeHandle.type === 'scale_bl') sx = (px - gx) / w0;
            }
            if (h0 > 0) {
              if (activeHandle.type === 'scale_br') sy = (gy - py) / h0;
              else if (activeHandle.type === 'scale_tl') sy = (py - gy) / h0;
              else if (activeHandle.type === 'scale_tr') sy = (py - gy) / h0;
              else if (activeHandle.type === 'scale_bl') sy = (gy - py) / h0;
            }

            sx = Math.max(0.05, sx);
            sy = Math.max(0.05, sy);

            const matrix = multiplyMatrices(
              translationMatrix(px, py),
              multiplyMatrices(scalingMatrix(sx, sy), translationMatrix(-px, -py))
            );

            shapesRef.current = shapesRef.current.map(s => {
              if (selectedShapeIdsRef.current.includes(s.id) && !s.locked) {
                const startState = dragStartShapeStatesRef.current[s.id];
                if (startState) {
                  return transformShape(startState, matrix);
                }
              }
              return s;
            });
            renderCanvasDirectly();
            return;
          }
        }

        if (activeHandle.isRotate) {
          const bbox = dragStartGroupBBoxRef.current;
          if (bbox) {
            const pxc = Math.round((bbox.x1 + bbox.x2) / 2);
            const pyc = Math.round((bbox.y1 + bbox.y2) / 2);
            const angle = Math.atan2(gy - pyc, gx - pxc) * 180 / Math.PI;
            const dAngle = angle - dragStartAngleRef.current;

            const matrix = multiplyMatrices(
              translationMatrix(pxc, pyc),
              multiplyMatrices(rotationMatrix(dAngle), translationMatrix(-pxc, -pyc))
            );

            shapesRef.current = shapesRef.current.map(s => {
              if (selectedShapeIdsRef.current.includes(s.id) && !s.locked) {
                const startState = dragStartShapeStatesRef.current[s.id];
                if (startState) {
                  return transformShape(startState, matrix);
                }
              }
              return s;
            });
            renderCanvasDirectly();
            return;
          }
        }
      }

      if (activeHandle && draggedShape && dragStartState) {

        const type = activeHandle.type;
        if (draggedShape.type === 'line') {
          if (type === 'x1_y1') { draggedShape.x1 = gx; draggedShape.y1 = gy; }
          else if (type === 'x2_y2') { draggedShape.x2 = gx; draggedShape.y2 = gy; }
        } else if (draggedShape.type === 'circle') {
          if (type === 'xc_yc') { draggedShape.xc = gx; draggedShape.yc = gy; }
          else if (type === 'r_handle') {
            draggedShape.r = Math.round(Math.hypot(gx - draggedShape.xc, gy - draggedShape.yc));
          }
        } else if (draggedShape.type === 'ellipse') {
          if (type === 'xc_yc') { draggedShape.xc = gx; draggedShape.yc = gy; }
          else if (type === 'rx_handle') { draggedShape.rx = Math.abs(gx - draggedShape.xc); }
          else if (type === 'ry_handle') { draggedShape.ry = Math.abs(gy - draggedShape.yc); }
        } else if (draggedShape.type === 'polygon') {
          if (type.startsWith('vertex_')) {
            draggedShape.vertices[activeHandle.idx] = { x: gx, y: gy };
          }
        }

        shapesRef.current = shapesRef.current.map(s => s.id === draggedShape.id ? draggedShape : s);
        renderCanvasDirectly();
        return;
      }

      if (draggedShape && dragStartState && activeToolRef.current === 'select') {
        const start = dragStartGridPosRef.current;
        const dx = gx - start.x;
        const dy = gy - start.y;

        const matrix = translationMatrix(dx, dy);

        shapesRef.current = shapesRef.current.map(s => {
          if (selectedShapeIdsRef.current.includes(s.id) && !s.locked) {
            const startState = dragStartShapeStatesRef.current[s.id];
            if (startState) {
              return transformShape(startState, matrix);
            }
          } else if (s.id === draggedShape.id && !s.locked) {
            return transformShape(dragStartState, matrix);
          }
          return s;
        });
        renderCanvasDirectly();
        return;
      }

      if (activeToolRef.current === 'pencil' || activeToolRef.current === 'eraser') {
        const list = polyVerticesRef.current;
        const last = list[list.length - 1];
        if (!last || last.x !== gx || last.y !== gy) {
          polyVerticesRef.current = [...list, { x: gx, y: gy }];
        }
        renderCanvasDirectly();
        return;
      }

      renderCanvasDirectly();
    }
  };

  const handleMouseUp = (e) => {
    if (!isDrawingRef.current) return;

    if (isSelectingAreaRef.current) {
      isSelectingAreaRef.current = false;
      isDrawingRef.current = false;

      const ax1 = Math.min(selectAreaStartRef.current.x, selectAreaCurrentRef.current.x);
      const ay1 = Math.min(selectAreaStartRef.current.y, selectAreaCurrentRef.current.y);
      const ax2 = Math.max(selectAreaStartRef.current.x, selectAreaCurrentRef.current.x);
      const ay2 = Math.max(selectAreaStartRef.current.y, selectAreaCurrentRef.current.y);
      const dx = ax2 - ax1;
      const dy = ay2 - ay1;

      // If the drag area is very small (treated as a click), deselect (unless shift is held)
      if (dx < 2 && dy < 2) {
        if (!e.shiftKey) {
          changeSelection([]);
        }
      } else {
        // Temukan seluruh shape yang berpotongan dengan area seleksi marquee
        const foundIds = [];
        for (let i = shapesRef.current.length - 1; i >= 0; i--) {
          const shape = shapesRef.current[i];
          if (!shape.visible || shape.locked || shape.type === 'flood' || shape.type === 'boundary' || shape.type === 'eraser') continue;

          const bbox = getShapeBoundingBox(shape);
          if (bbox) {
            const intersects = bbox.x1 <= ax2 && bbox.x2 >= ax1 && bbox.y1 <= ay2 && bbox.y2 >= ay1;
            if (intersects) {
              foundIds.push(shape.id);
            }
          }
        }

        let nextSelected;
        if (e.shiftKey) {
          const currentIds = selectedShapeIdsRef.current;
          const toggled = [...currentIds];
          foundIds.forEach(id => {
            const idx = toggled.indexOf(id);
            if (idx > -1) {
              toggled.splice(idx, 1);
            } else {
              toggled.push(id);
            }
          });
          nextSelected = toggled;
        } else {
          nextSelected = foundIds;
        }

        changeSelection(nextSelected);
      }

      renderCanvasDirectly();
      return;
    }

    const scale = gridScaleRef.current;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    let gx = Math.floor(mx / scale);
    let gy = Math.floor(my / scale);

    if (gridSnapRef.current) {
      gx = Math.round(gx / 2) * 2;
      gy = Math.round(gy / 2) * 2;
    }

    const start = startPosRef.current;
    const tool = activeToolRef.current;
    const sColor = strokeColorRef.current;
    const sWidth = lineWidthRef.current;
    const sType = lineTypeRef.current;

    if (draggedShapeRef.current || activeHandleRef.current) {
      setShapes([...shapesRef.current]);
      pushState([...shapesRef.current]);

      draggedShapeRef.current = null;
      dragStartShapeStateRef.current = null;
      activeHandleRef.current = null;
      isDrawingRef.current = false;
      return;
    }

    if (tool === 'polygon') {
      return;
    }

    if (tool === 'pencil') {
      const list = polyVerticesRef.current;
      if (list.length >= 1) {
        const id = generateId('pencil');
        const newShape = {
          id, name: `Freehand Sketch [${shapes.length + 1}]`,
          type: 'polygon', vertices: list, closed: false,
          color: sColor, thickness: sWidth, lineType: sType,
          visible: true, locked: false
        };
        pushState([...shapes, newShape]);
        changeSelection([id]);
      }
      polyVerticesRef.current = [];
      isDrawingRef.current = false;
      renderCanvasDirectly();
      return;
    }

    if (tool === 'eraser') {
      const list = polyVerticesRef.current;
      if (list.length >= 1) {
        // 1. Dapatkan semua koordinat yang dilalui kuas penghapus berukuran R=8
        const R = 8;
        const erasedSet = new Set();
        let strokePoints = [];
        
        if (list.length === 1) {
          strokePoints.push(list[0]);
        } else {
          for (let i = 0; i < list.length - 1; i++) {
            strokePoints = strokePoints.concat(bresenhamLine(list[i].x, list[i].y, list[i + 1].x, list[i + 1].y));
          }
        }
        
        strokePoints.forEach(pt => {
          for (let dx = -R; dx <= R; dx++) {
            for (let dy = -R; dy <= R; dy++) {
              if (dx * dx + dy * dy <= R * R) {
                erasedSet.add(`${pt.x + dx},${pt.y + dy}`);
              }
            }
          }
        });

        // 2. Lakukan penghapusan secara destruktif pada setiap bentuk geometri yang ada
        const nextShapes = [];
        let anyModified = false;

        shapes.forEach(shape => {
          if (shape.type === 'flood' || shape.type === 'boundary') {
            nextShapes.push(shape);
            return;
          }

          const shapePixels = getShapePixels(shape);
          const remainingPixels = shapePixels.filter(pt => !erasedSet.has(`${pt.x},${pt.y}`));

          if (remainingPixels.length < shapePixels.length) {
            anyModified = true;
            if (remainingPixels.length > 0) {
              // Pecah sisa piksel menjadi bagian-bagian terhubung menggunakan BFS
              const components = splitPointsIntoComponents(remainingPixels);
              components.forEach((comp, idx) => {
                const partSuffix = components.length > 1 ? ` (Part ${idx + 1})` : '';
                nextShapes.push({
                  id: generateId('points'),
                  name: `${shape.name}${partSuffix}`,
                  type: 'points',
                  points: comp,
                  color: shape.color,
                  thickness: 1, // tipe points dirender per koordinat 1px
                  visible: shape.visible,
                  locked: shape.locked
                });
              });
            }
            // Jika sisa piksel === 0, objek dihapus sepenuhnya dari daftar
          } else {
            // Objek utuh tanpa modifikasi
            nextShapes.push(shape);
          }
        });

        if (anyModified) {
          pushState(nextShapes);
          changeSelection([]);
        }
      }
      polyVerticesRef.current = [];
      isDrawingRef.current = false;
      renderCanvasDirectly();
      return;
    }

    let newShape = null;
    const id = generateId('shape');

    const x1 = Math.min(start.x, gx);
    const y1 = Math.min(start.y, gy);
    const x2 = Math.max(start.x, gx);
    const y2 = Math.max(start.y, gy);
    const xc = (x1 + x2) / 2;
    const yc = (y1 + y2) / 2;
    const W = x2 - x1;
    const H = y2 - y1;

    if (tool === 'line-bresenham') {
      newShape = { id, name: `Garis [${shapes.length + 1}]`, type: 'line', x1: start.x, y1: start.y, x2: gx, y2: gy, color: sColor, thickness: sWidth, lineType: sType, fillColor: 'none', fillStyle: 'solid', visible: true, locked: false };
    } else if (tool === 'circle-midpoint') {
      const r = Math.round(Math.hypot(gx - start.x, gy - start.y));
      newShape = { id, name: `Lingkaran [${shapes.length + 1}]`, type: 'circle', xc: start.x, yc: start.y, r, color: sColor, thickness: sWidth, lineType: sType, fillColor: fillColorRef.current, fillStyle: fillStyleRef.current, visible: true, locked: false };
    } else if (tool === 'ellipse-midpoint') {
      const rx = Math.abs(gx - start.x);
      const ry = Math.abs(gy - start.y);
      newShape = { id, name: `Elips [${shapes.length + 1}]`, type: 'ellipse', xc: start.x, yc: start.y, rx, ry, color: sColor, thickness: sWidth, lineType: sType, fillColor: fillColorRef.current, fillStyle: fillStyleRef.current, visible: true, locked: false };
    } else if (tool === 'rect') {
      newShape = {
        id, name: `Kotak [${shapes.length + 1}]`, type: 'polygon',
        vertices: [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }],
        closed: true, color: sColor, thickness: sWidth, lineType: sType, fillColor: fillColorRef.current, fillStyle: fillStyleRef.current, visible: true, locked: false
      };
    } else if (tool === 'triangle') {
      newShape = {
        id, name: `Segitiga [${shapes.length + 1}]`, type: 'polygon',
        vertices: [{ x: Math.round(xc), y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }],
        closed: true, color: sColor, thickness: sWidth, lineType: sType, fillColor: fillColorRef.current, fillStyle: fillStyleRef.current, visible: true, locked: false
      };
    } else if (tool === 'diamond') {
      newShape = {
        id, name: `Belah Ketupat [${shapes.length + 1}]`, type: 'polygon',
        vertices: [{ x: Math.round(xc), y: y1 }, { x: x2, y: Math.round(yc) }, { x: Math.round(xc), y: y2 }, { x: x1, y: Math.round(yc) }],
        closed: true, color: sColor, thickness: sWidth, lineType: sType, fillColor: fillColorRef.current, fillStyle: fillStyleRef.current, visible: true, locked: false
      };
    } else if (tool === 'arrow') {
      newShape = {
        id, name: `Panah Kanan [${shapes.length + 1}]`, type: 'polygon',
        vertices: [
          { x: x1, y: Math.round(y1 + 0.35 * H) },
          { x: Math.round(x1 + 0.6 * W), y: Math.round(y1 + 0.35 * H) },
          { x: Math.round(x1 + 0.6 * W), y: y1 },
          { x: x2, y: Math.round(yc) },
          { x: Math.round(x1 + 0.6 * W), y: y2 },
          { x: Math.round(x1 + 0.6 * W), y: Math.round(y1 + 0.65 * H) },
          { x: x1, y: Math.round(y1 + 0.65 * H) }
        ],
        closed: true, color: sColor, thickness: sWidth, lineType: sType, fillColor: fillColorRef.current, fillStyle: fillStyleRef.current, visible: true, locked: false
      };
    } else if (tool === 'star') {
      const v = [];
      for (let i = 0; i < 10; i++) {
        const theta = i * Math.PI / 5 - Math.PI / 2;
        const rx = i % 2 === 0 ? W / 2 : W / 5;
        const ry = i % 2 === 0 ? H / 2 : H / 5;
        v.push({ x: Math.round(xc + rx * Math.cos(theta)), y: Math.round(yc + ry * Math.sin(theta)) });
      }
      newShape = { id, name: `Bintang [${shapes.length + 1}]`, type: 'polygon', vertices: v, closed: true, color: sColor, thickness: sWidth, lineType: sType, fillColor: fillColorRef.current, fillStyle: fillStyleRef.current, visible: true, locked: false };
    } else if (tool === 'heart') {
      const v = [];
      for (let i = 0; i < 40; i++) {
        const t = i * 2 * Math.PI / 40;
        const hx = 16 * Math.sin(t) * Math.sin(t) * Math.sin(t);
        const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        v.push({ x: Math.round(xc + hx * (W / 32)), y: Math.round(yc + hy * (H / 29)) });
      }
      newShape = { id, name: `Jantung [${shapes.length + 1}]`, type: 'polygon', vertices: v, closed: true, color: sColor, thickness: sWidth, lineType: sType, fillColor: fillColorRef.current, fillStyle: fillStyleRef.current, visible: true, locked: false };
    }

    if (newShape) {
      const updatedList = [...shapes, newShape];
      pushState(updatedList);
      changeSelection([id]);
    }

    isDrawingRef.current = false;
  };

  const handleFinishPolygon = () => {
    const list = polyVerticesRef.current;
    if (list.length < 2) return;

    const id = generateId('poly');
    const newShape = {
      id, name: `Polygon Bebas [${shapes.length + 1}]`, type: 'polygon', vertices: list, closed: true, color: strokeColor, thickness: lineWidth, lineType, fillColor: fillColorRef.current, fillStyle: fillStyleRef.current, visible: true, locked: false
    };

    pushState([...shapes, newShape]);
    polyVerticesRef.current = [];
    setPolyLength(0);
    isDrawingRef.current = false;
    changeSelection([id]);
    renderCanvasDirectly();
  };

  // --- TRANSFORMAASI GESER / SHEAR ---
  const applyShear = () => {
    const target = shapes.find(s => s.id === selectedShapeId);
    if (!target) return;

    const pivot = getPivotPoint(target);
    const tToOrigin = translationMatrix(-pivot.x, -pivot.y);
    const tBack = translationMatrix(pivot.x, pivot.y);

    const shM = shearingMatrix(parseFloat(shx), parseFloat(shy));
    const finalM = multiplyMatrices(tBack, multiplyMatrices(shM, tToOrigin));

    const newShapes = shapes.map(s => {
      if (s.id === selectedShapeId && !s.locked) {
        return transformShape(s, finalM);
      }
      return s;
    });

    pushState(newShapes);
  };

  const applyTransformation = (type) => {
    const target = shapes.find(s => s.id === selectedShapeId);
    if (!target) return;

    const pivot = getPivotPoint(target);
    const tToOrigin = translationMatrix(-pivot.x, -pivot.y);
    const tBack = translationMatrix(pivot.x, pivot.y);

    let matrix = identityMatrix();

    if (type === 'translate') {
      matrix = translationMatrix(parseFloat(tx), parseFloat(ty));
    } else if (type === 'rotate') {
      const rot = rotationMatrix(parseFloat(rotationAngle));
      matrix = multiplyMatrices(tBack, multiplyMatrices(rot, tToOrigin));
    } else if (type === 'scale') {
      const sc = scalingMatrix(parseFloat(sx), parseFloat(sy));
      matrix = multiplyMatrices(tBack, multiplyMatrices(sc, tToOrigin));
    }

    const newShapes = shapes.map(s => {
      if (s.id === selectedShapeId && !s.locked) {
        return transformShape(s, matrix);
      }
      return s;
    });

    pushState(newShapes);
  };

  // --- COPIES & LAYERS SORT ---
  const handleDuplicateShape = (id) => {
    const target = shapes.find(s => s.id === id);
    if (!target) return;
    const id2 = generateId('shape');
    const clone = JSON.parse(JSON.stringify(target));
    clone.id = id2;
    clone.name = `${target.name} (Copy)`;

    if (clone.type === 'line') {
      clone.x1 += 3; clone.y1 += 3;
      clone.x2 += 3; clone.y2 += 3;
    } else if (clone.type === 'circle' || clone.type === 'ellipse') {
      clone.xc += 3; clone.yc += 3;
    } else if (clone.type === 'polygon' || clone.type === 'eraser') {
      clone.vertices = clone.vertices.map(v => ({ x: v.x + 3, y: v.y + 3 }));
    } else if (clone.type === 'points') {
      clone.points = clone.points.map(v => ({ x: v.x + 3, y: v.y + 3 }));
    }

    pushState([...shapes, clone]);
    changeSelection([id2]);
  };

  const moveLayerUp = (index) => {
    if (index === shapes.length - 1) return;
    const list = [...shapes];
    const temp = list[index];
    list[index] = list[index + 1];
    list[index + 1] = temp;
    pushState(list);
  };

  const moveLayerDown = (index) => {
    if (index === 0) return;
    const list = [...shapes];
    const temp = list[index];
    list[index] = list[index - 1];
    list[index - 1] = temp;
    pushState(list);
  };

  const toggleVisibility = (id) => {
    const updated = shapes.map(s => s.id === id ? { ...s, visible: !s.visible } : s);
    pushState(updated);
  };

  const toggleLock = (id) => {
    const updated = shapes.map(s => s.id === id ? { ...s, locked: !s.locked } : s);
    pushState(updated);
  };



  const handleRenameShape = (id, newName) => {
    if (!newName.trim()) return;
    const updated = shapes.map(s => s.id === id ? { ...s, name: newName } : s);
    setShapes(updated);
  };

  // --- TEKS MODUL UNTUK LAPORAN ---
  const DOCS = {
    line: {
      title: "Algoritma Pembentukan Garis (Bresenham)",
      explanation: "Algoritma Bresenham merasterisasi garis lurus secara cepat menggunakan matematika integer murni tanpa pembagian float. Persamaan keputusan awal didasarkan pada parameter keputusan P_0 = 2*dy - dx. Pada setiap langkah, nilai x dinaikkan. Jika P_k < 0, koordinat berikutnya adalah (x + 1, y) dan P_{k+1} = P_k + 2*dy. Jika P_k >= 0, koordinat berikutnya adalah (x + 1, y + 1) dan P_{k+1} = P_k + 2*dy - 2*dx.",
      code: `// Persamaan Keputusan Garis Bresenham:
// P_0 = 2*dy - dx
// P_{k+1} = P_k + 2*dy (jika P_k < 0)
// P_{k+1} = P_k + 2*dy - 2*dx (jika P_k >= 0)

function bresenhamLine(x1, y1, x2, y2) {
  const points = [];
  const dx = Math.abs(x2 - x1);
  const dy = Math.abs(y2 - y1);
  const sx = x1 < x2 ? 1 : -1;
  const sy = y1 < y2 ? 1 : -1;
  let err = dx - dy;
  let x = x1; let y = y1;

  while (true) {
    points.push({ x, y });
    if (x === x2 && y === y2) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
  return points;
}`
    },
    circle: {
      title: "Algoritma Midpoint Lingkaran & Elips",
      explanation: "Algoritma Midpoint Lingkaran menentukan koordinat kurva terdekat dengan menganalisis parameter keputusan p_k = 1 - r. Jika p_k < 0, koordinat berikutnya adalah (x + 1, y) dan p_{k+1} = p_k + 2*x + 3. Jika p_k >= 0, koordinat berikutnya adalah (x + 1, y - 1) dan p_{k+1} = p_k + 2*(x - y) + 5. Memanfaatkan simetri 8-bagian (8-way symmetry). Untuk elips, kurva dibagi menjadi Region 1 (kemiringan < 1, parameter keputusan p1_0 = ry^2 - rx^2*ry + 0.25*rx^2) dan Region 2 (kemiringan >= 1, parameter keputusan p2_0 = ry^2*(x0 + 0.5)^2 + rx^2*(y0 - 1)^2 - rx^2*ry^2) dengan plot simetri 4-arah (4-way symmetry).",
      code: `// Persamaan Lingkaran: x^2 + y^2 = r^2
// Parameter Awal Midpoint: P_0 = 1 - r
// P_{k+1} = P_k + 2*x + 3 (jika P_k < 0)
// P_{k+1} = P_k + 2*(x - y) + 5 (jika P_k >= 0)

function midpointCircle(xc, yc, r) {
  const points = [];
  let x = 0, y = r, p = 1 - r;
  const plot8 = (xc, yc, x, y) => {
    points.push({ x: xc + x, y: yc + y }, { x: xc - x, y: yc + y },
                { x: xc + x, y: yc - y }, { x: xc - x, y: yc - y },
                { x: xc + y, y: yc + x }, { x: xc - y, y: yc + x },
                { x: xc + y, y: yc - x }, { x: xc - y, y: yc - x });
  };
  plot8(xc, yc, x, y);
  while (x < y) {
    x++;
    if (p < 0) p += 2 * x + 1;
    else { y--; p += 2 * (x - y) + 1; }
    plot8(xc, yc, x, y);
  }
  return points;
}`
    },
    fill: {
      title: "Algoritma Pewarnaan & Arsir Area (Flood Fill BFS)",
      explanation: "Queue-based BFS Flood Fill mewarnai piksel tetangga (4-way adjacency) dengan antrean iteratif untuk mencegah Stack Overflow. Pola arsir (hatching) dihitung menggunakan modulo koordinat grid (gx, gy) saat mewarnai piksel:\n" +
        "- Solid: Mewarnai setiap sel secara padat.\n" +
        "- Arsir Diagonal: Terwarnai jika (gx + gy) % 4 === 0\n" +
        "- Arsir Horizontal: Terwarnai jika gy % 4 === 0\n" +
        "- Arsir Vertikal: Terwarnai jika gx % 4 === 0\n" +
        "- Arsir Silang (Cross Hatch): Terwarnai jika (gx + gy) % 4 === 0 || (gx - gy) % 4 === 0",
      code: `// Pola Modulo Arsir (Hatching Formulas):
// - Diagonal: (gx + gy) % 4 === 0
// - Horizontal: gy % 4 === 0
// - Vertikal: gx % 4 === 0
// - Silang: (gx + gy) % 4 === 0 || (gx - gy) % 4 === 0

function run32FloodFill(buf32, startX, startY, fillColorUint, w, h, scale, cols, rows, hatchStyle) {
  const queue = [startY * cols + startX];
  const visited = new Uint8Array(cols * rows);
  visited[startY * cols + startX] = 1;
  while (queue.length > 0) {
    const idx = queue.shift();
    const cx = idx % cols; const cy = Math.floor(idx / cols);
    setValWithHatch(cx, cy, fillColorUint, hatchStyle);
    // Masukkan tetangga 4-way yang warnanya sama ke dalam queue...
  }
}`
    },
    shapes: {
      title: "Formulasi 12 Primitives Geometri",
      explanation: "Seluruh geometri di MiniPaint didefinisikan secara matematis melalui koordinat titik:\n" +
        "- Line: (x1,y1) ke (x2,y2)\n" +
        "- Circle/Ellipse: Titik pusat (xc, yc) dengan jari-jari r atau rx & ry\n" +
        "- Rectangle: Poligon 4 titik: TL, TR, BR, BL\n" +
        "- Triangle: Poligon 3 titik sama kaki: Puncak di (xc, y1), kaki di (x2,y2) & (x1,y2)\n" +
        "- Diamond: Belah ketupat berbasis 4 koordinat tengah sisi bounding box\n" +
        "- Right Arrow: Poligon 7 titik dengan koordinat proporsional terhadap bounding box\n" +
        "- 5-point Star: Poligon 10 titik berseling antara radius luar (W/2) dan radius dalam (W/5) dengan sudut theta_i = i * PI / 5 - PI / 2\n" +
        "- Heart: Kurva parametrik poligon 40 titik berdasarkan persamaan: x = 16*sin(t)^3, y = -(13*cos(t) - 5*cos(2t) - 2*cos(3t) - cos(4t))\n" +
        "- Freehand Pencil: Menggabungkan koordinat sapuan kuas bebas yang dihubungkan garis Bresenham\n" +
        "- Points: Daftar koordinat piksel absolut dari hasil pemecahan penghapus destruktif",
      code: `// Persamaan Parametrik Jantung (Heart Curve):
// x(t) = 16 * sin(t)^3
// y(t) = -(13*cos(t) - 5*cos(2*t) - 2*cos(3*t) - cos(4*t))
// t dalam rentang [0, 2*PI]

function generateHeartVertices(xc, yc, W, H) {
  const v = [];
  for (let i = 0; i < 40; i++) {
    const t = i * 2 * Math.PI / 40;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = -(13 * Math.cos(t) - 5 * Math.cos(2*t) - 2 * Math.cos(3*t) - Math.cos(4*t));
    v.push({ x: Math.round(xc + hx * (W / 32)), y: Math.round(yc + hy * (H / 29)) });
  }
  return v;
}`
    },
    matrix: {
      title: "Matriks Transformasi Homogen 2D 3x3",
      explanation: "Seluruh transformasi objek diselesaikan menggunakan koordinat homogen [x, y, 1]^T dan dikalikan dengan matriks 3x3. Untuk melakukan transformasi (seperti Rotasi theta atau Skala sx,sy) terhadap titik pivot kustom (px, py), koordinat objek dipindahkan ke origin (0,0), ditransformasikan, lalu dipindahkan kembali ke pivot awal:\n" +
        "M_total = T(px, py) * M_transform * T(-px, -py). Shearing menggeser koordinat searah sumbu X (faktor shx) atau Y (faktor shy). Mirror mencerminkan koordinat terhadap sumbu X, Y, atau Origin kanvas.",
      code: `// 1. Translasi T(tx, ty):
// | 1  0  tx |
// | 0  1  ty |
// | 0  0   1 |

// 2. Rotasi R(theta):
// | cos(a) -sin(a)  0 |
// | sin(a)  cos(a)  0 |
// |   0       0     1 |

// 3. Penskalaan S(sx, sy):
// | sx  0   0 |
// | 0   sy  0 |
// | 0   0   1 |

// 4. Shearing (Kemiringan) Sh(shx, shy):
// |  1  shx  0 |
// | shy  1   0 |
// |  0   0   1 |

// 5. Pencerminan (Reflection):
// Sumbu X: | 1  0  0 |   Sumbu Y: | -1  0  0 |
//          | 0 -1  0 |            |  0  1  0 |
//          | 0  0  1 |            |  0  0  1 |`
    },
    animation: {
      title: "Sistem Animasi & Interpolasi Per Bingkai",
      explanation: "Sistem animasi memperbarui properti transformasi objek terpilih pada setiap siklus tick timer:\n" +
        "- Translasi: Menambahkan nilai vx dan vy ke koordinat objek pada setiap tick. Jika menabrak batas kanvas (X_min, Y_min, X_max, Y_max) dalam mode Bounce, arah kecepatan dibalik: vx = -vx atau vy = -vy.\n" +
        "- Rotasi: Sudut theta ditambahkan secara konstan pada setiap frame, dan matriks rotasi homogen 3x3 diaplikasikan ulang terhadap titik pivot pivot (T * R * T^-1) agar preview objek berputar dinamis.",
      code: `// Rumus Batasan Tabrakan Animasi Memantul (Bounce):
// if (x + dx - pad < 0 || x + dx + pad > canvasWidth) vx = -vx;
// if (y + dy - pad < 0 || y + dy + pad > canvasHeight) vy = -vy;

// Update koordinat translasi per frame:
// x_baru = x_lama + vx * kecepatan
// y_baru = y_lama + vy * kecepatan`
    },
    eraser: {
      title: "Penghapus Destruktif & BFS Connected Components",
      explanation: "Penghapus bekerja secara destruktif pada tingkat piksel koordinat: sapuan kuas merasterisasi posisi lintasan (lebar 16px) menjadi set piksel terhapus. Objek terhapus dikurangi pikselnya dan diubah tipenya menjadi 'points'. Jika penghapusan memutus objek menjadi beberapa bagian terpisah, Breadth-First Search (BFS) 8-arah (8-adjacency) mendeteksi pulau-pulau piksel tersisa dan memecahnya menjadi objek mandiri baru (Part 1, Part 2, dst) yang masing-masing tetap mendukung manipulasi matriks 3x3.",
      code: `// BFS 8-Adjacency untuk pemisahan pulau piksel:
function splitPointsIntoComponents(points) {
  const pointMap = new Map();
  points.forEach(pt => pointMap.set(\`\${pt.x},\${pt.y}\`, pt));
  const components = [];
  while (pointMap.size > 0) {
    const startPt = pointMap.get(pointMap.keys().next().value);
    const queue = [startPt]; const comp = [];
    while (queue.length > 0) {
      const curr = queue.shift(); comp.push(curr);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const key = \`\${curr.x + dx},\${curr.y + dy}\`;
          if (pointMap.has(key)) {
            queue.push(pointMap.get(key));
            pointMap.delete(key);
          }
        }
      }
    }
    components.push(comp);
  }
  return components;
}`
    },
    selection: {
      title: "Seleksi Canva-Style & Ray-Casting Polygon",
      explanation: "Fitur seleksi mendeteksi objek di bawah kursor dengan toleransi Euclidean jarak garis tipis (Math.hypot(pt.x - gx, pt.y - gy) <= selectTolerance) dengan toleransi dinamis (8px). Untuk area tertutup, algoritma Ray-Casting Even-Odd menghitung persilangan garis horizontal untuk mendeteksi apakah titik klik berada di dalam poligon. Drag area seleksi (marquee) menyeleksi semua objek yang bounding box-nya tumpang tindih dengan area seret, dan menekan Shift memungkinkan penambahan/pengurangan seleksi kelompok secara fleksibel.",
      code: `// Algoritma Ray-Casting Point-in-Polygon (Even-Odd Rule):
function isPointInPolygon(gx, gy, vertices) {
  let inside = false;
  const v = vertices;
  for (let k = 0, l = v.length - 1; k < v.length; l = k++) {
    const xi = v[k].x, yi = v[k].y;
    const xj = v[l].x, yj = v[l].y;
    const intersect = ((yi > gy) !== (yj > gy))
        && (gx < (xj - xi) * (gy - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}`
    }
  };

  return (
    <div className="app-container">
      {/* 1. TOP HEADER OPTIONS BAR */}
      <header className="app-header">
        <div className="brand">
          <div className="brand-logo">🎨</div>
          <div className="brand-text">
            <h1>MiniPaint 2D Desktop</h1>
            <p>Miniatur Paint - Proyek Akhir Grafika Komputer</p>
          </div>
        </div>

        {/* Undo Redo */}
        <div className="toolbar-group bg-dark-pill">
          <button className="tool-btn-pill" onClick={handleUndo} disabled={undoStack.length === 0}>↩ Undo</button>
          <button className="tool-btn-pill" onClick={handleRedo} disabled={redoStack.length === 0}>↪ Redo</button>
          <div className="v-divider" />
          <button className="tool-btn-pill danger" onClick={handleClear}>🧹 Clear Canvas</button>
        </div>

        {/* Tema Latar Belakang */}
        <div className="toolbar-group bg-dark-pill">
          <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Background:</label>
          <select 
            className="styled-select-compact" 
            value={canvasTheme} 
            onChange={(e) => setCanvasTheme(e.target.value)}
          >
            <option value="transparent">Photoshop Checkerboard</option>
            <option value="light">Light (Putih)</option>
            <option value="dark">Dark (Gelap)</option>
          </select>
        </div>

        {/* Resolusi & Grid */}
        <div className="toolbar-group bg-dark-pill">
          <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Resolusi:</label>
          <select 
            className="styled-select-compact" 
            value={`${canvasWidth}x${canvasHeight}`} 
            onChange={(e) => {
              const [w, h] = e.target.value.split('x').map(Number);
              setCanvasWidth(w);
              setCanvasHeight(h);
            }}
          >
            {RESOLUTIONS.map(res => (
              <option key={`${res.w}x${res.h}`} value={`${res.w}x${res.h}`}>{res.name}</option>
            ))}
          </select>

          <div className="v-divider" />

          <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Grid Scale:</label>
          <select 
            className="styled-select-compact" 
            value={gridScale} 
            onChange={(e) => setGridScale(Number(e.target.value))}
          >
            <option value="1">1px (HiRes)</option>
            <option value="2">2px</option>
            <option value="4">4px</option>
            <option value="8">8px</option>
            <option value="12">12px</option>
            <option value="16">16px</option>
          </select>
          
          <button 
            className={`tool-btn-pill ${showGridLines ? 'active' : ''}`}
            onClick={() => setShowGridLines(!showGridLines)}
            disabled={gridScale < 4}
            title="Toggles helper lines (hanya skala >= 4)"
          >
            🌐 Grid Lines
          </button>
        </div>

        <div className="app-meta">
          <span className="badge font-mono">120 FPS</span>
          <span className="badge">Project Akhir</span>
        </div>
      </header>

      {/* 2. BODY UTAMA */}
      <div className="app-body">
        
        {/* A. FLOATING DOCK TOOLBOX (LEFT SIDE) */}
        <div className="floating-toolbox" style={{ height: '540px', overflowY: 'auto', width: '64px' }}>
          <button 
            className={`toolbox-btn ${activeTool === 'select' ? 'active' : ''}`}
            onClick={() => {
              setActiveTool('select');
              setShowReflectionPreview(false);
            }}
            title="Seleksi & Ubah Objek (Pointer)"
          >
            <span>🔍</span>
            <label>Select</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'pencil' ? 'active' : ''}`}
            onClick={() => {
              setActiveTool('pencil');
              setShowReflectionPreview(false);
            }}
            title="Gambar Bebas (Freehand Brush)"
          >
            <span>✏️</span>
            <label>Pen</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'eraser' ? 'active' : ''}`}
            onClick={() => {
              setActiveTool('eraser');
              setShowReflectionPreview(false);
            }}
            title="Penghapus Bebas (Eraser)"
          >
            <span>🧽</span>
            <label>Eraser</label>
          </button>
          
          <div className="h-divider" />
          
          <button 
            className={`toolbox-btn ${activeTool === 'line-bresenham' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('line-bresenham');
              setShowReflectionPreview(false);
            }} 
            title="Garis (Bresenham)"
          >
            <span>➖</span>
            <label>Garis</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'circle-midpoint' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('circle-midpoint');
              setShowReflectionPreview(false);
            }} 
            title="Lingkaran (Midpoint)"
          >
            <span>⭕</span>
            <label>Circle</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'ellipse-midpoint' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('ellipse-midpoint');
              setShowReflectionPreview(false);
            }} 
            title="Elips (Midpoint)"
          >
            <span>🥚</span>
            <label>Elips</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'rect' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('rect');
              setShowReflectionPreview(false);
            }} 
            title="Kotak (Rectangle)"
          >
            <span>⬜</span>
            <label>Kotak</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'triangle' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('triangle');
              setShowReflectionPreview(false);
            }} 
            title="Segitiga"
          >
            <span>🔺</span>
            <label>Segitiga</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'diamond' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('diamond');
              setShowReflectionPreview(false);
            }} 
            title="Belah Ketupat"
          >
            <span>💎</span>
            <label>Diamond</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'arrow' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('arrow');
              setShowReflectionPreview(false);
            }} 
            title="Panah Kanan"
          >
            <span>➡️</span>
            <label>Panah</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'star' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('star');
              setShowReflectionPreview(false);
            }} 
            title="Bintang 5"
          >
            <span>⭐</span>
            <label>Bintang</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'heart' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('heart');
              setShowReflectionPreview(false);
            }} 
            title="Jantung Parametrik"
          >
            <span>❤️</span>
            <label>Heart</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'polygon' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('polygon');
              setShowReflectionPreview(false);
            }} 
            title="Polygon Bebas"
          >
            <span>⬡</span>
            <label>Poly</label>
          </button>

          <div className="h-divider" />

          <button 
            className={`toolbox-btn ${activeTool === 'flood-fill' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('flood-fill');
              setShowReflectionPreview(false);
            }} 
            title="Flood Fill (Mewarnai area)"
          >
            <span>🪣</span>
            <label>Flood</label>
          </button>

          <button 
            className={`toolbox-btn ${activeTool === 'boundary-fill' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTool('boundary-fill');
              setShowReflectionPreview(false);
            }} 
            title="Boundary Fill"
          >
            <span>🎨</span>
            <label>Bound</label>
          </button>

          {activeTool === 'polygon' && polyLength > 0 && (
            <>
              <div className="h-divider" />
              <button className="toolbox-btn success" onClick={handleFinishPolygon} title="Simpan Polygon">
                <span>✓</span>
                <label>Simpan</label>
              </button>
            </>
          )}
        </div>

        {/* B. WORKSPACE KANVAS */}
        <section className="workspace-area">
          <div className="canvas-container">
            <div className="canvas-wrapper">
              <canvas
                ref={canvasRef}
                width={canvasWidth}
                height={canvasHeight}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
              />
              <div className="pixel-grid-layer" />
            </div>
          </div>

          {/* STATUS FOOTER */}
          <div className="status-bar">
            <div>
              Resolusi Kanvas: {canvasWidth}x{canvasHeight} | Grid Sel: {cols}x{rows}
            </div>
            <div>
              Koordinat Mouse: <span id="status-mouse-coords" className="status-coordinates font-mono">X: 0, Y: 0</span>
            </div>
          </div>
        </section>

        {/* C. INSPECTOR PANEL (RIGHT SIDEBAR) */}
        <aside className="sidebar">
          
          {/* SEKSI 1: PROPERTIS ATRIBUT & ARSIR */}
          <section className="panel-section">
            <div className="panel-title">
              <span>🎨</span> PROPERTIS ATRIBUT
            </div>

            {/* Checkbox Snapping & Sketchy */}
            <div className="grid-2col" style={{ marginBottom: '0.75rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.75rem', color: '#e2e8f0', cursor: 'pointer' }}>
                <input type="checkbox" checked={gridSnap} onChange={(e) => setGridSnap(e.target.checked)} style={{ accentColor: '#8b5cf6' }} />
                🧲 Grid Snap
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.75rem', color: '#e2e8f0', cursor: 'pointer' }}>
                <input type="checkbox" checked={sketchyMode} onChange={(e) => setSketchyMode(e.target.checked)} style={{ accentColor: '#8b5cf6' }} />
                ✏️ Sketchy
              </label>
            </div>

            {/* Pilihan Arsir Area (Hatch Style) */}
            {(activeTool === 'flood-fill' || activeTool === 'boundary-fill') && (
              <div className="input-row" style={{ background: 'rgba(139, 92, 246, 0.08)', padding: '0.5rem', borderRadius: '0.375rem', border: '1px solid rgba(139,92,246,0.2)' }}>
                <label style={{ color: '#a5b4fc', fontWeight: '600' }}>Gaya Arsir (Hatch Style)</label>
                <select 
                  className="styled-select" 
                  value={hatchStyle} 
                  onChange={(e) => setHatchStyle(e.target.value)}
                  style={{ marginTop: '0.25rem' }}
                >
                  <option value="solid">Solid (Warna Penuh)</option>
                  <option value="diagonal">Arsir Diagonal (Stripe)</option>
                  <option value="horizontal">Arsir Horizontal</option>
                  <option value="vertical">Arsir Vertikal</option>
                  <option value="cross">Arsir Silang (Cross Hatch)</option>
                </select>
              </div>
            )}

            {/* Warna stroke */}
            <div className="input-row" style={{ marginTop: '0.75rem' }}>
              <label>Pilihan Warna Utama (Outline)</label>
              <div className="color-swatch-container">
                {COLOR_PRESETS.map(c => (
                  <div 
                    key={c}
                    className={`color-swatch ${strokeColor === c ? 'active' : ''}`}
                    style={{ backgroundColor: c }}
                    onClick={() => changeStrokeColor(c)}
                  />
                ))}
              </div>
              <div className="color-inputs">
                <input 
                  type="color" 
                  className="color-picker-btn"
                  value={strokeColor} 
                  onChange={(e) => changeStrokeColor(e.target.value)} 
                />
                <input 
                  type="text" 
                  className="styled-input" 
                  value={strokeColor.toUpperCase()} 
                  onChange={(e) => changeStrokeColor(e.target.value)}
                />
              </div>
            </div>

            {/* Warna Isi (Fill Color) & Gaya Isi */}
            <div className="input-row" style={{ marginTop: '0.75rem', background: 'rgba(139, 92, 246, 0.04)', padding: '0.5rem', borderRadius: '0.375rem' }}>
              <label style={{ color: '#a5b4fc', fontWeight: '600' }}>Warna Isi & Gaya (Fill)</label>
              <div className="color-swatch-container">
                <div 
                  className={`color-swatch ${fillColor === 'none' ? 'active' : ''}`}
                  style={{ 
                    background: 'linear-gradient(45deg, transparent 45%, red 45%, red 55%, transparent 55%)',
                    border: '1px solid var(--border-color)'
                  }}
                  onClick={() => changeFillColor('none')}
                  title="Tanpa Isi (Transparan)"
                />
                {COLOR_PRESETS.map(c => (
                  <div 
                    key={c}
                    className={`color-swatch ${fillColor === c ? 'active' : ''}`}
                    style={{ backgroundColor: c }}
                    onClick={() => changeFillColor(c)}
                  />
                ))}
              </div>
              <div className="color-inputs" style={{ marginBottom: '0.5rem' }}>
                <input 
                  type="color" 
                  className="color-picker-btn"
                  disabled={fillColor === 'none'}
                  value={fillColor === 'none' ? '#ffffff' : fillColor} 
                  onChange={(e) => changeFillColor(e.target.value)} 
                />
                <input 
                  type="text" 
                  className="styled-input" 
                  disabled={fillColor === 'none'}
                  value={fillColor === 'none' ? 'NONE' : fillColor.toUpperCase()} 
                  onChange={(e) => changeFillColor(e.target.value)}
                />
              </div>

              <select 
                className="styled-select"
                disabled={fillColor === 'none'}
                value={fillStyle} 
                onChange={(e) => changeFillStyle(e.target.value)}
              >
                <option value="solid">Solid (Warna Penuh)</option>
                <option value="diagonal">Arsir Diagonal</option>
                <option value="horizontal">Arsir Horizontal</option>
                <option value="vertical">Arsir Vertikal</option>
                <option value="cross">Arsir Silang (Cross Hatch)</option>
              </select>
            </div>

            {/* Slider Grayscale (Atribut Output) */}
            <div className="input-row">
              <label>Grayscale (Warna Abu-Abu): {grayscaleAmount}%</label>
              <div className="range-slider">
                <input 
                  type="range" 
                  min="0" 
                  max="100" 
                  value={grayscaleAmount}
                  onChange={(e) => setGrayscaleAmount(Number(e.target.value))}
                />
                <span className="range-value">{grayscaleAmount}%</span>
              </div>
            </div>

            {/* Ketebalan & Tipe Garis */}
            <div className="grid-2col">
              <div className="input-row">
                <label>Tipe Garis</label>
                <select 
                  className="styled-select" 
                  value={lineType} 
                  onChange={(e) => changeLineType(e.target.value)}
                >
                  <option value="solid">Solid (Utuh)</option>
                  <option value="dashed">Dashed</option>
                  <option value="dotted">Dotted</option>
                </select>
              </div>

              <div className="input-row">
                <label>Tebal Garis</label>
                <div className="range-slider">
                  <input 
                    type="range" 
                    min="1" 
                    max="9" 
                    step="2" 
                    value={lineWidth} 
                    onChange={(e) => changeLineWidth(Number(e.target.value))}
                  />
                  <span className="range-value">{lineWidth}px</span>
                </div>
              </div>
            </div>
          </section>

          {/* SEKSI 2: MATRIKS TRANSFORMAASI & SHEAR */}
          <section className="panel-section">
            <div className="panel-title">
              <span>📐</span> TRANSFORMAASI MATRIKS 2D
            </div>

            {/* Mode Pivot */}
            <div className="input-row">
              <label>Pusat Pivot Transformasi</label>
              <select 
                className="styled-select" 
                value={pivotMode} 
                onChange={(e) => setPivotMode(e.target.value)}
              >
                <option value="center">Pusat Objek (Center)</option>
                <option value="origin">Origin (0,0)</option>
                <option value="custom">Koordinat Kustom</option>
              </select>
            </div>

            {pivotMode === 'custom' && (
              <div className="grid-2col input-row">
                <div>
                  <label>Pivot X</label>
                  <input 
                    type="number" 
                    className="styled-input" 
                    value={customPivotX}
                    onChange={(e) => setCustomPivotX(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label>Pivot Y</label>
                  <input 
                    type="number" 
                    className="styled-input" 
                    value={customPivotY}
                    onChange={(e) => setCustomPivotY(Number(e.target.value))}
                  />
                </div>
              </div>
            )}

            {/* Translasi & Shear */}
            <div className="input-row">
              <label>Translasi (Tx, Ty)</label>
              <div className="grid-3col">
                <input type="number" className="styled-input" value={tx} onChange={(e) => setTx(e.target.value)} />
                <input type="number" className="styled-input" value={ty} onChange={(e) => setTy(e.target.value)} />
                <button className="tool-btn" onClick={() => applyTransformation('translate')}>Apply</button>
              </div>
            </div>

            <div className="input-row">
              <label>Rotasi (Derajat θ)</label>
              <div className="grid-2col">
                <input type="number" className="styled-input" value={rotationAngle} onChange={(e) => setRotationAngle(e.target.value)} />
                <button className="tool-btn" onClick={() => applyTransformation('rotate')}>Apply Rot</button>
              </div>
            </div>

            <div className="input-row">
              <label>Penskalaan (Sx, Sy)</label>
              <div className="grid-3col">
                <input type="number" step="0.1" className="styled-input" value={sx} onChange={(e) => setSx(e.target.value)} />
                <input type="number" step="0.1" className="styled-input" value={sy} onChange={(e) => setSy(e.target.value)} />
                <button className="tool-btn" onClick={() => applyTransformation('scale')}>Apply Sc</button>
              </div>
            </div>

            {/* Shear (Kemiringan) */}
            <div className="input-row" style={{ background: 'rgba(245, 158, 11, 0.05)', padding: '0.4rem', borderRadius: '0.25rem', border: '1px solid rgba(245, 158, 11, 0.15)' }}>
              <label style={{ color: '#fba518' }}>Shearing / Skew (Shx, Shy)</label>
              <div className="grid-3col" style={{ marginTop: '0.25rem' }}>
                <input type="number" step="0.1" className="styled-input" value={shx} onChange={(e) => setShx(e.target.value)} placeholder="Shx" />
                <input type="number" step="0.1" className="styled-input" value={shy} onChange={(e) => setShy(e.target.value)} placeholder="Shy" />
                <button className="tool-btn" onClick={applyShear} style={{ borderColor: 'rgba(245, 158, 11, 0.4)' }}>Apply Sh</button>
              </div>
            </div>
          </section>

          {/* SEKSI 3: PENCERMINAN (REFLECTION COILS) */}
          {selectedShapeId !== null && (
            <section className="panel-section" style={{ background: 'rgba(16, 185, 129, 0.04)', borderBottom: '2px solid rgba(16, 185, 129, 0.2)' }}>
              <div className="panel-title" style={{ color: '#34d399' }}>
                <span>🪞</span> FITUR PENCERMINAN (MIRROR)
              </div>

              <div className="input-row">
                <label>Pilih Sumbu Pencerminan</label>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <button 
                    className={`tool-btn-pill ${reflectionAxis === 'x' ? 'active' : ''}`}
                    onClick={() => { setReflectionAxis('x'); setShowReflectionPreview(true); }}
                    style={{ flex: 1, padding: '0.3rem 0.5rem', background: reflectionAxis === 'x' ? 'var(--emerald)' : '' }}
                  >
                    Sumbu X (Vertikal)
                  </button>
                  <button 
                    className={`tool-btn-pill ${reflectionAxis === 'y' ? 'active' : ''}`}
                    onClick={() => { setReflectionAxis('y'); setShowReflectionPreview(true); }}
                    style={{ flex: 1, padding: '0.3rem 0.5rem', background: reflectionAxis === 'y' ? 'var(--emerald)' : '' }}
                  >
                    Sumbu Y (Horiz)
                  </button>
                  <button 
                    className={`tool-btn-pill ${reflectionAxis === 'origin' ? 'active' : ''}`}
                    onClick={() => { setReflectionAxis('origin'); setShowReflectionPreview(true); }}
                    style={{ flex: 1, padding: '0.3rem 0.5rem', background: reflectionAxis === 'origin' ? 'var(--emerald)' : '' }}
                  >
                    Origin (Pusat)
                  </button>
                </div>
              </div>

              {showReflectionPreview && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.5rem' }}>
                  <div style={{ fontSize: '0.7rem', color: '#6ee7b7', textAlign: 'center' }}>
                    💡 Preview cermin ditampilkan sebagai titik-titik oranye di kanvas.
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button className="action-btn-success" onClick={handleConfirmReflection} style={{ flex: 1, fontSize: '0.75rem', padding: '0.4rem' }}>
                      Konfirmasi Mirror
                    </button>
                    <button className="action-btn-danger" onClick={() => setShowReflectionPreview(false)} style={{ flex: 1, fontSize: '0.75rem', padding: '0.4rem' }}>
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* SEKSI 4: LAYERS / OBJECT LIST */}
          <section className="panel-section" style={{ maxHeight: '180px', overflowY: 'auto' }}>
            <div className="panel-title">
              <span>📋</span> DAFTAR LAPISAN LAYERS ({shapes.filter(s => s.type !== 'eraser').length})
            </div>
            
            <div className="object-list">
              {shapes.map((s, idx) => {
                if (s.type === 'eraser') return null;
                return (
                  <div 
                    key={s.id} 
                    className={`object-item ${selectedShapeIds.includes(s.id) ? 'selected' : ''}`}
                    onClick={(e) => {
                      if (e.shiftKey) {
                        const isAlreadySelected = selectedShapeIds.includes(s.id);
                        if (isAlreadySelected) {
                          changeSelection(selectedShapeIds.filter(id => id !== s.id));
                        } else {
                          changeSelection([...selectedShapeIds, s.id]);
                        }
                      } else {
                        changeSelection([s.id]);
                      }
                    }}
                  >
                    <div className="obj-info">
                      <button className="delete-btn" onClick={(e) => { e.stopPropagation(); toggleVisibility(s.id); }} title="Tampilkan/Sembunyikan">
                        {s.visible ? '👁️' : '🕶️'}
                      </button>
                      <button className="delete-btn" onClick={(e) => { e.stopPropagation(); toggleLock(s.id); }} title="Kunci Transformasi">
                        {s.locked ? '🔒' : '🔓'}
                      </button>
                      <input 
                        type="text" 
                        className="styled-input-borderless"
                        value={s.name} 
                        onChange={(e) => handleRenameShape(s.id, e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                      />
                    </div>
                    
                    <div style={{ display: 'flex', gap: '0.15rem' }}>
                      <button className="delete-btn" onClick={(e) => { e.stopPropagation(); moveLayerUp(idx); }} disabled={idx === shapes.length - 1} title="Bawa ke Atas">
                        🔼
                      </button>
                      <button className="delete-btn" onClick={(e) => { e.stopPropagation(); moveLayerDown(idx); }} disabled={idx === 0} title="Kirim ke Bawah">
                        🔽
                      </button>
                      <button className="delete-btn" onClick={(e) => { e.stopPropagation(); handleDuplicateShape(s.id); }} title="Duplikat Layer">
                        👯
                      </button>
                      <button className="delete-btn" onClick={(e) => { e.stopPropagation(); handleDeleteShape(s.id); }} title="Hapus Layer">
                        🗑️
                      </button>
                    </div>
                  </div>
                );
              })}
              {shapes.filter(s => s.type !== 'eraser').length === 0 && (
                <div style={{ padding: '0.75rem', textAlign: 'center', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Belum ada objek. Gambar di kanvas.
                </div>
              )}
            </div>
          </section>

          {/* SEKSI 5: ENGINE ANIMASI */}
          <section className="panel-section">
            <div className="panel-title">
              <span>⚙️</span> ENGINE ANIMASI REAL-TIME
            </div>
            
            <div className="input-row">
              <label>Gaya Animasi</label>
              <select className="styled-select" value={animationType} onChange={(e) => setAnimationType(e.target.value)}>
                <option value="rotate">Spin (Object Center)</option>
                <option value="orbit">Orbit (Canvas Center)</option>
                <option value="pulse">Pulse (Denyut Skala)</option>
                <option value="bounce">Bounce (Memantul)</option>
              </select>
            </div>

            <div className="input-row">
              <label>Kecepatan Animasi</label>
              <div className="range-slider">
                <input type="range" min="1" max="5" value={animationSpeed} onChange={(e) => setAnimationSpeed(Number(e.target.value))} />
                <span className="range-value">{animationSpeed}x</span>
              </div>
            </div>

            <button className={`play-btn ${isPlaying ? 'playing' : ''} action-btn-primary`} onClick={() => setIsPlaying(!isPlaying)}>
              {isPlaying ? '⏸ Jeda Animasi' : '▶ Jalankan Animasi'}
            </button>
          </section>

        </aside>

        {/* D. LAPORAN DOCK PANEL */}
        <aside className="sidebar" style={{ width: '380px', borderLeft: '1px solid var(--border-color)', borderRight: 'none' }}>
          <div className="doc-tab">
            <div className="panel-title" style={{ padding: '1rem 1rem 0.5rem 1rem', borderBottom: 'none' }}>
              <span>📝</span> Info Fitur
            </div>
            
            <nav className="doc-nav">
              <button className={`doc-nav-item ${activeDocTab === 'line' ? 'active' : ''}`} onClick={() => setActiveDocTab('line')}>Garis</button>
              <button className={`doc-nav-item ${activeDocTab === 'circle' ? 'active' : ''}`} onClick={() => setActiveDocTab('circle')}>Midpoint</button>
              <button className={`doc-nav-item ${activeDocTab === 'fill' ? 'active' : ''}`} onClick={() => setActiveDocTab('fill')}>Flood</button>
              <button className={`doc-nav-item ${activeDocTab === 'shapes' ? 'active' : ''}`} onClick={() => setActiveDocTab('shapes')}>Geometri</button>
              <button className={`doc-nav-item ${activeDocTab === 'matrix' ? 'active' : ''}`} onClick={() => setActiveDocTab('matrix')}>Matriks</button>
              <button className={`doc-nav-item ${activeDocTab === 'animation' ? 'active' : ''}`} onClick={() => setActiveDocTab('animation')}>Animasi</button>
              <button className={`doc-nav-item ${activeDocTab === 'eraser' ? 'active' : ''}`} onClick={() => setActiveDocTab('eraser')}>Penghapus</button>
              <button className={`doc-nav-item ${activeDocTab === 'selection' ? 'active' : ''}`} onClick={() => setActiveDocTab('selection')}>Seleksi</button>
            </nav>

            <div className="doc-content">
              <div className="doc-section" style={{ gap: '0.75rem' }}>
                <div className="doc-card">
                  <h3>{DOCS[activeDocTab].title}</h3>
                  <p style={{ fontSize: '0.8rem', lineHeight: '1.4' }}>{DOCS[activeDocTab].explanation}</p>
                  <pre>
                    <code>{DOCS[activeDocTab].code}</code>
                  </pre>
                </div>
                
                <div className="doc-card" style={{ background: 'rgba(139, 92, 246, 0.04)' }}>
                  <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', margin: 0 }}>
                    💡 Kode ini terintegrasi langsung pada modul <code style={{ color: 'white' }}>src/mathUtils.js</code> dalam proyek desktop Anda.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </aside>

      </div>
    </div>
  );
}

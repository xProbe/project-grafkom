/**
 * MODUL MATEMATIKA & ALGORITMA GRAFIKA KOMPUTER 2D
 * 
 * Modul ini berisi implementasi algoritma primitif grafika komputer 
 * dan handler transformasi matriks 2D sesuai kebutuhan akademik.
 */

// =========================================================================
// 1. ALGORITMA PEMBENTUKAN GARIS (BRESENHAM)
// =========================================================================

/**
 * Menggenerasikan titik-titik koordinat garis antara (x1, y1) dan (x2, y2)
 * menggunakan Algoritma Bresenham.
 */
export function bresenhamLine(x1, y1, x2, y2) {
  const points = [];
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  x2 = Math.round(x2);
  y2 = Math.round(y2);

  const dx = Math.abs(x2 - x1);
  const dy = Math.abs(y2 - y1);
  const sx = x1 < x2 ? 1 : -1;
  const sy = y1 < y2 ? 1 : -1;
  let err = dx - dy;

  let x = x1;
  let y = y1;

  // Loop utama pembentukan titik
  while (true) {
    points.push({ x, y });
    
    if (x === x2 && y === y2) break;
    
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }

  return points;
}

// =========================================================================
// 2. ALGORITMA PEMBENTUKAN LINGKARAN & ELIPS (MIDPOINT)
// =========================================================================

/**
 * Menggenerasikan titik-titik koordinat lingkaran dengan pusat (xc, yc) 
 * dan jari-jari (r) menggunakan Algoritma Midpoint.
 */
export function midpointCircle(xc, yc, r) {
  const points = [];
  xc = Math.round(xc);
  yc = Math.round(yc);
  r = Math.round(r);

  let x = 0;
  let y = r;
  let p = 1 - r; // Nilai parameter keputusan awal

  // Helper untuk melakukan plot 8-way symmetry
  const plot8Points = (xc, yc, x, y) => {
    points.push({ x: xc + x, y: yc + y });
    points.push({ x: xc - x, y: yc + y });
    points.push({ x: xc + x, y: yc - y });
    points.push({ x: xc - x, y: yc - y });
    points.push({ x: xc + y, y: yc + x });
    points.push({ x: xc - y, y: yc + x });
    points.push({ x: xc + y, y: yc - x });
    points.push({ x: xc - y, y: yc - x });
  };

  plot8Points(xc, yc, x, y);

  while (x < y) {
    x++;
    if (p < 0) {
      p += 2 * x + 1;
    } else {
      y--;
      p += 2 * (x - y) + 1;
    }
    plot8Points(xc, yc, x, y);
  }

  return points;
}

/**
 * Menggenerasikan titik-titik koordinat elips dengan pusat (xc, yc),
 * jari-jari horizontal rx, dan jari-jari vertikal ry menggunakan Algoritma Midpoint.
 */
export function midpointEllipse(xc, yc, rx, ry) {
  const points = [];
  xc = Math.round(xc);
  yc = Math.round(yc);
  rx = Math.round(rx);
  ry = Math.round(ry);

  let rx2 = rx * rx;
  let ry2 = ry * ry;
  let twoRx2 = 2 * rx2;
  let twoRy2 = 2 * ry2;

  // Helper untuk plot 4-way symmetry
  const plot4Points = (xc, yc, x, y) => {
    points.push({ x: xc + x, y: yc + y });
    points.push({ x: xc - x, y: yc + y });
    points.push({ x: xc + x, y: yc - y });
    points.push({ x: xc - x, y: yc - y });
  };

  // REGION 1
  let x = 0;
  let y = ry;
  let px = 0;
  let py = twoRx2 * y;

  plot4Points(xc, yc, x, y);

  // Parameter keputusan awal Region 1
  let p = Math.round(ry2 - (rx2 * ry) + (0.25 * rx2));
  while (px < py) {
    x++;
    px += twoRy2;
    if (p < 0) {
      p += ry2 + px;
    } else {
      y--;
      py -= twoRx2;
      p += ry2 + px - py;
    }
    plot4Points(xc, yc, x, y);
  }

  // REGION 2
  // Parameter keputusan awal Region 2
  p = Math.round(ry2 * (x + 0.5) * (x + 0.5) + rx2 * (y - 1) * (y - 1) - rx2 * ry2);
  while (y > 0) {
    y--;
    py -= twoRx2;
    if (p > 0) {
      p += rx2 - py;
    } else {
      x++;
      px += twoRy2;
      p += rx2 - py + px;
    }
    plot4Points(xc, yc, x, y);
  }

  return points;
}

// =========================================================================
// 3. ALGORITMA MEWARNAI AREA (FLOOD FILL & BOUNDARY FILL)
// =========================================================================

/**
 * Mengecek kesamaan warna antara dua array [R, G, B, A] dengan toleransi
 */
function isColorMatch(c1, c2, threshold = 10) {
  return (
    Math.abs(c1[0] - c2[0]) <= threshold &&
    Math.abs(c1[1] - c2[1]) <= threshold &&
    Math.abs(c1[2] - c2[2]) <= threshold &&
    Math.abs(c1[3] - c2[3]) <= threshold
  );
}

/**
 * Algoritma Flood Fill berbasis antrian (Queue) untuk menghindari Stack Overflow.
 */
export function floodFill(canvas, startX, startY, fillRGB) {
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  startX = Math.round(startX);
  startY = Math.round(startY);

  const getPixelColor = (x, y) => {
    const idx = (y * width + x) * 4;
    return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
  };

  const setPixelColor = (x, y, color) => {
    const idx = (y * width + x) * 4;
    data[idx] = color[0];
    data[idx + 1] = color[1];
    data[idx + 2] = color[2];
    data[idx + 3] = color[3] !== undefined ? color[3] : 255;
  };

  const targetColor = getPixelColor(startX, startY);
  // Jika warna target sama dengan warna isi, batalkan
  if (isColorMatch(targetColor, fillRGB)) return;

  const queue = [[startX, startY]];
  const visited = new Uint8Array(width * height);
  visited[startY * width + startX] = 1;

  while (queue.length > 0) {
    const [cx, cy] = queue.shift();
    setPixelColor(cx, cy, fillRGB);

    // 4-way adjacency
    const neighbors = [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1]
    ];

    for (const [nx, ny] of neighbors) {
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        const pos = ny * width + nx;
        if (!visited[pos]) {
          visited[pos] = 1;
          const currentColor = getPixelColor(nx, ny);
          if (isColorMatch(currentColor, targetColor)) {
            queue.push([nx, ny]);
          }
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Algoritma Boundary Fill berbasis antrian (Queue) untuk mewarnai area
 * hingga mencapai piksel dengan warna batas tertentu.
 */
export function boundaryFill(canvas, startX, startY, boundaryRGB, fillRGB) {
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  startX = Math.round(startX);
  startY = Math.round(startY);

  const getPixelColor = (x, y) => {
    const idx = (y * width + x) * 4;
    return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
  };

  const setPixelColor = (x, y, color) => {
    const idx = (y * width + x) * 4;
    data[idx] = color[0];
    data[idx + 1] = color[1];
    data[idx + 2] = color[2];
    data[idx + 3] = color[3] !== undefined ? color[3] : 255;
  };

  const current = getPixelColor(startX, startY);
  if (isColorMatch(current, boundaryRGB) || isColorMatch(current, fillRGB)) return;

  const queue = [[startX, startY]];
  const visited = new Uint8Array(width * height);
  visited[startY * width + startX] = 1;

  while (queue.length > 0) {
    const [cx, cy] = queue.shift();
    setPixelColor(cx, cy, fillRGB);

    // 4-way adjacency
    const neighbors = [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1]
    ];

    for (const [nx, ny] of neighbors) {
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        const pos = ny * width + nx;
        if (!visited[pos]) {
          visited[pos] = 1;
          const val = getPixelColor(nx, ny);
          if (!isColorMatch(val, boundaryRGB) && !isColorMatch(val, fillRGB)) {
            queue.push([nx, ny]);
          }
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

// =========================================================================
// 4. TRANSFORMAASI MATRIKS 2D (HOMOGENEOUS 3x3)
// =========================================================================

/**
 * Menghasilkan Matriks Identitas 3x3
 */
export function identityMatrix() {
  return [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1]
  ];
}

/**
 * Menghasilkan Matriks Translasi 2D
 */
export function translationMatrix(tx, ty) {
  return [
    [1, 0, tx],
    [0, 1, ty],
    [0, 0,  1]
  ];
}

/**
 * Menghasilkan Matriks Rotasi 2D (Sudut dalam derajat, berlawanan arah jarum jam)
 */
export function rotationMatrix(degrees) {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [
    [cos, -sin, 0],
    [sin,  cos, 0],
    [0,    0,   1]
  ];
}

/**
 * Menghasilkan Matriks Penskalaan (Scaling) 2D
 */
export function scalingMatrix(sx, sy) {
  return [
    [sx,  0, 0],
    [ 0, sy, 0],
    [ 0,  0, 1]
  ];
}

/**
 * Mengalikan dua matriks 3x3 A dan B (A x B)
 */
export function multiplyMatrices(A, B) {
  const C = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0]
  ];

  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      C[i][j] = A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j];
    }
  }
  return C;
}

/**
 * Mengaplikasikan matriks transformasi M ke titik (x, y)
 * Homogeneous coordinates: [x', y', 1]^T = M * [x, y, 1]^T
 */
export function applyMatrixToPoint(M, x, y) {
  const nx = M[0][0] * x + M[0][1] * y + M[0][2];
  const ny = M[1][0] * x + M[1][1] * y + M[1][2];
  return { x: nx, y: ny };
}

/**
 * Menghasilkan Matriks Shearing (Kemiringan) 2D
 * shx = faktor kemiringan horizontal, shy = faktor kemiringan vertikal
 */
export function shearingMatrix(shx, shy) {
  return [
    [1, shx, 0],
    [shy, 1, 0],
    [0,   0, 1]
  ];
}

/**
 * Menghasilkan Matriks Pencerminan (Reflection) 2D
 * refX = cerminkan terhadap sumbu X (y' = -y)
 * refY = cerminkan terhadap sumbu Y (x' = -x)
 */
export function reflectionMatrix(refX, refY) {
  return [
    [refY ? -1 : 1, 0, 0],
    [0, refX ? -1 : 1, 0],
    [0, 0, 1]
  ];
}

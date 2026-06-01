# HALAMAN PENGESAHAN

(Halaman ini ditandatangani dosen dan mahasiswa pada saat presentasi)

---

# BAB I TEORI DASAR

## I.1 Pendahuluan
*(Isi dengan pengertian umum grafika komputer, hubungan antara grafika komputer dan ilmu komputer serta manfaat grafika komputer. Sekitar dua atau tiga alinea)*

## I.2 Sistem Grafika
### 1.2.1 Teknologi Display
*(Penjelasan mengenai teknologi display)*

### 1.2.2 Raster-Scan System
*(Penjelasan mengenai raster-scan)*

### 1.2.3 Random-Scan System
*(Penjelasan mengenai random-scan)*

### 1.2.4 Peralatan Input Interaktif
*(Penjelasan mengenai mouse, keyboard, digitizer, dll)*

## I.3 Output Primitif
### 1.3.1 Titik dan Garis
*(Teori dasar titik dan garis)*

### 1.3.2 Algoritma Pembentukan Garis
*(Penjelasan DDA dan Bresenham)*

### 1.3.3 Algoritma Pembentukan Lingkaran dan Elipse
*(Penjelasan algoritma midpoint / Bresenham untuk lingkaran)*

### 1.3.4 Fill Area Primitif
*(Penjelasan mengenai scan-line polygon fill, flood fill, boundary fill)*

## I.4 Atribut Output Primitif
### 1.4.1 Atribut Titik
*(Penjelasan atribut ukuran dan warna titik)*

### 1.4.2 Atribut Kurva dan Garis
*(Penjelasan atribut ketebalan garis, tipe garis/dashed/dotted)*

### 1.4.3 Warna dan Grayscale
*(Penjelasan model warna RGB, CMYK, dan Grayscale)*

## I.5 Transformasi Dua Dimensi
### 1.5.1 Translasi
*(Teori dan rumus translasi)*

### 1.5.2 Rotasi
*(Teori dan rumus rotasi)*

### 1.5.3 Skala
*(Teori dan rumus penskalaan)*

### 1.5.4 Matriks Transformasi
*(Representasi matriks homogen untuk transformasi 2D)*


# BAB II PERANCANGAN APLIKASI

## 2.1 Perancangan Menu
*(Jelaskan struktur menu aplikasi yang akan dibuat)*

## 2.2 Perancangan Antar Muka Pengguna
*(Tampilkan rancangan/mockup UI aplikasi)*


# BAB III IMPLEMENTASI PROGRAM

## 3.1 Perangkat Keras yang Digunakan
Perangkat keras yang digunakan dalam pengembangan aplikasi ini adalah komputer dengan spesifikasi sebagai berikut:
- **Prosesor**: Intel Core / AMD Ryzen (Multi-core Processor, min. 2.0 GHz)
- **Memori Utama (RAM)**: DDR4 8 GB / 16 GB
- **Penyimpanan**: Solid State Drive (SSD) dengan ruang kosong minimal 500 MB
- **Display**: Layar beresolusi 1920x1080 (Full HD) untuk visibilitas optimal

## 3.2 Perangkat Lunak yang Digunakan
Perangkat lunak yang digunakan selama pengembangan dan eksekusi program meliputi:
- **Sistem Operasi**: Windows 10/11 64-bit
- **Lingkungan Pengembangan (IDE)**: Visual Studio Code
- **Bahasa Pemrograman**: JavaScript (ES6+), HTML5, dan CSS3
- **Runtime & Bundler**: Node.js v20.x, npm v10.x, dan Vite v8.x
- **Framework & Libraries**: React v19.x (Frontend UI) dan Electron v30.x (Desktop Shell wrapper)

## 3.3 Tampilan dan Modul Program
Aplikasi ini dikembangkan dalam struktur desktop terpadu yang memisahkan bagian antarmuka pengguna (React) dengan modul perhitungan matematis grafika komputer secara modular pada file `src/mathUtils.js`. Berikut adalah penjelasan potongan kode dan alur algoritma penting yang diimplementasikan:

### 3.3.1 Algoritma Pembentukan Garis (Bresenham's Algorithm)
Algoritma Bresenham digunakan untuk menggambar garis lurus diskrit dari koordinat $(x_1, y_1)$ ke $(x_2, y_2)$. Algoritma ini bekerja dengan efisiensi tinggi menggunakan aritmatika bilangan bulat (integer arithmetic) untuk menghindari kalkulasi pecahan. Penentuan piksel berikutnya dilakukan berdasarkan nilai parameter keputusan (`err`) yang dikurangi atau ditambah secara bersyarat.

```javascript
export function bresenhamLine(x1, y1, x2, y2) {
  const points = [];
  x1 = Math.round(x1); y1 = Math.round(y1);
  x2 = Math.round(x2); y2 = Math.round(y2);

  const dx = Math.abs(x2 - x1);
  const dy = Math.abs(y2 - y1);
  const sx = x1 < x2 ? 1 : -1;
  const sy = y1 < y2 ? 1 : -1;
  let err = dx - dy;

  let x = x1;
  let y = y1;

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
```

### 3.3.2 Algoritma Pembentukan Lingkaran (Midpoint Circle Algorithm)
Algoritma Midpoint Lingkaran menentukan posisi piksel terdekat dengan keliling lingkaran sesungguhnya melalui parameter keputusan. Menggunakan prinsip simetri 8 bagian (8-way symmetry), kalkulasi hanya perlu dilakukan untuk oktan pertama ($0 \le x \le y$) dan kemudian direfleksikan ke 7 oktan lainnya untuk membentuk lingkaran penuh secara cepat.

```javascript
export function midpointCircle(xc, yc, r) {
  const points = [];
  xc = Math.round(xc); yc = Math.round(yc); r = Math.round(r);
  let x = 0;
  let y = r;
  let p = 1 - r;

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
```

### 3.3.3 Algoritma Pembentukan Elips (Midpoint Ellipse Algorithm)
Algoritma pembentukan elips membagi proses gambar menjadi dua wilayah (Region 1 dan Region 2). Region 1 menghitung titik di mana kemiringan kurva kurang dari $-1$ ($dy/dx < 1$), sedangkan Region 2 menangani kemiringan lebih dari atau sama dengan $-1$. Algoritma memetakan titik-titik tersebut menggunakan simetri 4 bagian (4-way symmetry).

```javascript
export function midpointEllipse(xc, yc, rx, ry) {
  const points = [];
  xc = Math.round(xc); yc = Math.round(yc); rx = Math.round(rx); ry = Math.round(ry);
  let rx2 = rx * rx;
  let ry2 = ry * ry;
  let twoRx2 = 2 * rx2;
  let twoRy2 = 2 * ry2;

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
  let p = Math.round(ry2 - (rx2 * ry) + (0.25 * rx2));
  while (px < py) {
    x++;
    px += twoRy2;
    if (p < 0) p += ry2 + px;
    else {
      y--;
      py -= twoRx2;
      p += ry2 + px - py;
    }
    plot4Points(xc, yc, x, y);
  }

  // REGION 2
  p = Math.round(ry2 * (x + 0.5) * (x + 0.5) + rx2 * (y - 1) * (y - 1) - rx2 * ry2);
  while (y > 0) {
    y--;
    py -= twoRx2;
    if (p > 0) p += rx2 - py;
    else {
      x++;
      px += twoRy2;
      p += rx2 - py + px;
    }
    plot4Points(xc, yc, x, y);
  }
  return points;
}
```

### 3.3.4 Pewarnaan Area: Flood Fill & Boundary Fill dengan Pola Arsir (Hatch Fill)
Algoritma Flood Fill dan Boundary Fill digunakan untuk mengisi area tertutup. Untuk mendapatkan performa tinggi (60-120 FPS) pada manipulasi piksel kanvas, algoritma diimplementasikan secara iteratif menggunakan struktur data antrian (Queue) berbasis *Breadth-First Search* (BFS) dengan ketetanggaan 4 piksel (*4-way adjacency*) langsung pada array penyangga 32-bit (`Uint32Array`).

Selain mewarnai area secara penuh (solid), aplikasi ini mendukung pengarsiran (Hatch Fill) dengan memanfaatkan koordinat piksel $(gx, gy)$ relatif terhadap kisi-kisi (grid). Piksel hanya diwarnai jika memenuhi kriteria modulo tertentu, namun ekspansi antrian BFS tetap dilanjutkan ke seluruh tetangga untuk memastikan warna tidak bocor:
1. **Arsir Diagonal**: `(gx + gy) % 4 === 0`
2. **Arsir Horizontal**: `gy % 4 === 0`
3. **Arsir Vertikal**: `gx % 4 === 0`
4. **Arsir Silang (Cross Hatch)**: `(gx + gy) % 4 === 0 || (gx - gy) % 4 === 0`

Berikut adalah potongan algoritma pengisian area pada buffer 32-bit:

```javascript
// Algoritma Flood Fill BFS pada penyangga 32-bit dengan Pola Arsir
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
```

### 3.3.5 Sistem Transformasi 2D Homogen (Matriks 3x3)
Transformasi objek 2D (Translasi, Rotasi, Penskalaan, Shearing, dan Pencerminan) diimplementasikan secara terpadu melalui representasi koordinat homogen $[x, y, 1]^T$ dikalikan matriks transformasi homogen $3 \times 3$. Penggabungan beberapa transformasi dilakukan dengan mengalikan matriks transformasi secara berurutan (komposisi matriks) sebelum diaplikasikan ke titik koordinat objek.

1. **Translasi**: Memindahkan objek dengan pergeseran $t_x$ dan $t_y$.
2. **Rotasi**: Memutar objek sebesar $\theta$ derajat berlawanan arah jarum jam.
3. **Penskalaan (Scaling)**: Mengubah ukuran objek dengan faktor skala $s_x$ dan $s_y$.
4. **Shearing (Kemiringan)**: Memiringkan bentuk geometri dengan faktor kemiringan horizontal $sh_x$ dan vertikal $sh_y$.
5. **Reflection (Pencerminan)**: Mencerminkan bentuk objek terhadap sumbu X, Y, atau titik origin pusat.

Berikut adalah potongan kode modul transformasi matriks 2D homogen:

```javascript
// Menghasilkan Matriks Identitas 3x3
export function identityMatrix() {
  return [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1]
  ];
}

// Menghasilkan Matriks Translasi 2D
export function translationMatrix(tx, ty) {
  return [
    [1, 0, tx],
    [0, 1, ty],
    [0, 0,  1]
  ];
}

// Menghasilkan Matriks Rotasi 2D (Sudut dalam derajat)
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

// Menghasilkan Matriks Penskalaan (Scaling) 2D
export function scalingMatrix(sx, sy) {
  return [
    [sx,  0, 0],
    [ 0, sy, 0],
    [ 0,  0, 1]
  ];
}

// Menghasilkan Matriks Shearing (Kemiringan) 2D
export function shearingMatrix(shx, shy) {
  return [
    [1, shx, 0],
    [shy, 1, 0],
    [0,   0, 1]
  ];
}

// Menghasilkan Matriks Pencerminan (Reflection) 2D
export function reflectionMatrix(refX, refY) {
  return [
    [refY ? -1 : 1, 0, 0],
    [0, refX ? -1 : 1, 0],
    [0, 0, 1]
  ];
}

// Mengalikan dua matriks 3x3 (A x B)
export function multiplyMatrices(A, B) {
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      C[i][j] = A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j];
    }
  }
  return C;
}

// Mengaplikasikan matriks transformasi M ke titik (x, y)
export function applyMatrixToPoint(M, x, y) {
  const nx = M[0][0] * x + M[0][1] * y + M[0][2];
  const ny = M[1][0] * x + M[1][1] * y + M[1][2];
  return { x: nx, y: ny };
}
```



# BAB IV KESIMPULAN DAN SARAN

## 4.1 Kesimpulan
*(Kesimpulan dari tugas yang dikerjakan)*

## 4.2 Saran
*(Saran untuk pengembangan aplikasi selanjutnya)*


# DAFTAR PUSTAKA
*(List referensi buku, paper, atau website yang digunakan)*

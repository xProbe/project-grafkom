/**
 * Script Utama untuk Aplikasi Grafika Komputer
 * Meliputi implementasi algoritma primitif dan transformasi
 */

const canvas = document.getElementById('main-canvas');
const ctx = canvas.getContext('2d');
let objects = []; // Menyimpan objek-objek yang digambar
let animationId = null;

// Helper: Menggambar pixel/titik (Atribut Titik)
function drawPixel(x, y, color = 'black') {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), 2, 2); // Ukuran titik 2x2
}

// Membersihkan kanvas
function clearCanvas() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    objects = [];
}

// Algoritma Garis DDA (Contoh implementasi kosong untuk dilanjutkan)
function drawLineDDA(x1, y1, x2, y2) {
    // TODO: Implementasi DDA Algorithm
    // Contoh sederhana bawaan canvas:
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
}

// Algoritma Garis Bresenham (Contoh implementasi kosong untuk dilanjutkan)
function drawLineBresenham(x1, y1, x2, y2) {
    // TODO: Implementasi Bresenham Algorithm
}

// Algoritma Lingkaran (Contoh implementasi kosong untuk dilanjutkan)
function drawCircle(xc, yc, radius) {
    // TODO: Implementasi Algoritma Midpoint/Bresenham Circle
    ctx.beginPath();
    ctx.arc(xc, yc, radius, 0, 2 * Math.PI);
    ctx.stroke();
}

// Fungsi Transformasi
function applyTranslation(tx, ty) {
    // TODO: Terapkan translasi pada objek
    console.log(`Translasi: tx=${tx}, ty=${ty}`);
}

function applyRotation(angle) {
    // TODO: Terapkan rotasi pada objek
    console.log(`Rotasi: ${angle} derajat`);
}

function applyScaling(sx, sy) {
    // TODO: Terapkan scaling pada objek
    console.log(`Skala: sx=${sx}, sy=${sy}`);
}

function startAnimation() {
    // TODO: Logika animasi objek (Translasi/Rotasi terus menerus)
    console.log("Animasi dimulai");
}

// Event Listeners UI
document.getElementById('btn-clear').addEventListener('click', clearCanvas);

document.getElementById('btn-dda-line').addEventListener('click', () => {
    // Contoh menggambar garis DDA statis
    drawLineDDA(100, 100, 300, 200);
});

document.getElementById('btn-circle').addEventListener('click', () => {
    // Contoh menggambar lingkaran
    drawCircle(400, 300, 50);
});

document.getElementById('btn-translate').addEventListener('click', () => {
    const tx = parseFloat(document.getElementById('tx').value);
    const ty = parseFloat(document.getElementById('ty').value);
    applyTranslation(tx, ty);
});

document.getElementById('btn-rotate').addEventListener('click', () => {
    const angle = parseFloat(document.getElementById('angle').value);
    applyRotation(angle);
});

document.getElementById('btn-scale').addEventListener('click', () => {
    const sx = parseFloat(document.getElementById('sx').value);
    const sy = parseFloat(document.getElementById('sy').value);
    applyScaling(sx, sy);
});

document.getElementById('btn-animate').addEventListener('click', () => {
    startAnimation();
});

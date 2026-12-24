// Complex pairs [real, imaginary]. The series uses scalar operations
// to avoid creating objects for every term.
export function multiply([a, b], [c, d]) {
    return [a * c - b * d, a * d + b * c];
}

export function polar(radius, angle) {
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
}

// Lanczos, g = 7. The reflection formula only needs Re(z) >= 1.
const lanczos = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7
];

export function logGamma(x, y) {
    let a = lanczos[0], b = 0;
    for (let i = 1; i < lanczos.length; i++) {
        const u = x + i - 1;
        const f = lanczos[i] / (u * u + y * y);
        a += u * f;
        b -= y * f;
    }
    const t = x + 6.5;
    const logR = Math.log(Math.hypot(t, y)), arg = Math.atan2(y, t);
    return [
        0.5 * Math.log(2 * Math.PI) + (x - 0.5) * logR - y * arg - t + Math.log(Math.hypot(a, b)),
        (x - 0.5) * arg + y * logR - y + Math.atan2(b, a)
    ];
}

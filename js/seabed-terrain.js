import * as THREE from 'three';

export const componentColors = ['#ff7626', '#fffaf0', '#5450ff'];

const componentTint = `
    #include <color_fragment>
    if (paletteMode != 0) {
        float difference = paletteMode == 1 ? bedBalance.x : bedBalance.y;
        vec3 dominant = difference > 0.0 ? realTint : imaginaryTint;
        diffuseColor.rgb = mix(equalTint, dominant, abs(difference));
    }
`;

// Work directly on the interpolated mesh, so guide lines follow inserted zeros
// and stay continuous across tiles. Fade dense lines before they start aliasing.
const guides = `
    varying vec3 bedPosition;
    varying vec2 bedBalance;
    uniform int paletteMode;
    uniform vec3 realTint;
    uniform vec3 equalTint;
    uniform vec3 imaginaryTint;
    uniform float contourStep;
    uniform float gridStep;
    uniform float depthLimit;
    uniform float pixelRatio;

    // Measure the distance to the nearest contour or grid line in screen pixels.
    float stroke(float value, float radius) {
        float footprint = fwidth(value) * pixelRatio;
        float distanceToLine = abs(fract(value + 0.5) - 0.5);
        float pixels = distanceToLine / max(footprint, 0.000001);
        float fade = 1.0 - smoothstep(0.12, 0.42, footprint);
        return fade * (1.0 - smoothstep(radius - 0.5, radius + 0.5, pixels));
    }

    vec3 drawGuides(vec3 base) {
        if (contourStep > 0.0) {
            float h = -bedPosition.y;
            float level = h / contourStep;
            float minor = stroke(level, 0.58);
            float major = stroke(level / 5.0, 0.93);
            float slope = smoothstep(0.00001, 0.0001, fwidth(level));
            float strength = max(0.47 * minor, 0.74 * major);
            if (level > 0.5 && h < depthLimit * 0.999999)
                base = mix(base, vec3(0.003, 0.061, 0.086), strength * slope);
        }
        if (gridStep > 0.0) {
            vec2 coord = bedPosition.xz / gridStep;
            float grid = max(stroke(coord.x, 0.56), stroke(coord.y, 0.56));
            base = mix(base, vec3(0.93, 0.98, 1.0), 0.56 * grid);
        }
        return base;
    }
`;

export class Terrain {
    constructor(world, limit) {
        this.sun = new THREE.DirectionalLight(0xffffff);
        this.ambient = new THREE.AmbientLight(0xffffff);
        world.add(this.sun, this.ambient);
        this.uniforms = {
            paletteMode: { value: 0 },
            realTint: { value: new THREE.Color(componentColors[0]) },
            equalTint: { value: new THREE.Color(componentColors[1]) },
            imaginaryTint: { value: new THREE.Color(componentColors[2]) },
            contourStep: { value: 0.5 }, gridStep: { value: 0 },
            depthLimit: { value: limit }, pixelRatio: { value: 1 }
        };
        this.material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
        this.material.onBeforeCompile = shader => {
            Object.assign(shader.uniforms, this.uniforms);
            shader.vertexShader = 'varying vec3 bedPosition; varying vec2 bedBalance; attribute vec2 balance;\n' + shader.vertexShader
                .replace('#include <begin_vertex>', '#include <begin_vertex>\n bedPosition = position; bedBalance = balance;');
            shader.fragmentShader = guides + shader.fragmentShader
                .replace('#include <color_fragment>', componentTint)
                .replace('#include <opaque_fragment>', 'outgoingLight = drawGuides(outgoingLight);\n#include <opaque_fragment>');
        };
        this.light(true, 45);
    }

    light(relief, degrees) {
        this.sun.intensity = relief ? 4 : 2.4;
        this.ambient.intensity = relief ? 0.84 : 1.15;
        if (relief) {
            const angle = THREE.MathUtils.degToRad(degrees);
            this.sun.position.set(Math.cos(angle), Math.tan(THREE.MathUtils.degToRad(35)), Math.sin(angle));
        } else {
            this.sun.position.set(4, 7, 3);
        }
    }
}

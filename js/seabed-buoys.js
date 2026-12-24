import * as THREE from 'three';

const gold = '#ffbd27', coral = '#ff5649', navy = '#122338';

// A single colored mesh per buoy style. Local units run from the waterline
// at y = 0 to the tip of the mast at y = 1.
function buoyGeometry(tint) {
    const vertices = [], colors = [];
    // Append the triangles of one buoy part and bake its optional shading into vertex colors.
    function part(geometry, color, shaded = false) {
        const { position, normal } = geometry.attributes;
        const rgb = new THREE.Color(color);
        const index = geometry.index;
        for (let i = 0; i < (index?.count ?? position.count); i++) {
            const j = index ? index.getX(i) : i;
            vertices.push(position.getX(j), position.getY(j), position.getZ(j));
            const light = shaded ? 0.73 + 0.26 * normal.getY(j) - 0.12 * normal.getX(j) : 1;
            colors.push(rgb.r * light, rgb.g * light, rgb.b * light);
        }
        geometry.dispose();
    }
    function ring(radius, tube, y, color) {
        part(new THREE.TorusGeometry(radius, tube, 8, 28).rotateX(Math.PI / 2).translate(0, y, 0), color, true);
    }
    // Build one face of the pennant from three points in the mast plane.
    function triangle(a, b, c, color) {
        const shape = new THREE.BufferGeometry();
        shape.setAttribute('position', new THREE.Float32BufferAttribute([
            ...a, 0, ...b, 0, ...c, 0
        ], 3));
        part(shape, color);
    }
    ring(0.177, 0.068, 0.025, navy);
    ring(0.17, 0.059, 0.054, '#ffffff');
    part(new THREE.CylinderGeometry(0.124, 0.124, 0.06, 24).translate(0, 0.047, 0), tint);
    part(new THREE.CylinderGeometry(0.026, 0.032, 0.92, 8).translate(0, 0.51, 0), navy);
    part(new THREE.SphereGeometry(0.044, 10, 8).translate(0, 0.967, 0), '#ffffff', true);
    // Keep the border and pennant in a single plane without overlapping faces.
    const base = [0, 0.568], top = [0, 0.958], tip = [0.57, 0.793];
    const low = [0, 0.606], high = [0, 0.922], end = [0.485, 0.793];
    triangle(low, high, end, tint);
    triangle(base, low, tip, navy);
    triangle(low, end, tip, navy);
    triangle(top, high, tip, navy);
    triangle(high, end, tip, navy);
    const result = new THREE.BufferGeometry();
    result.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    result.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return result;
}

export class Buoys {
    constructor(world, zeros) {
        this.loaded = new Set();
        this.groups = [true, false].map(trivial => {
            const count = zeros.filter(z => z.trivial === trivial).length;
            const mesh = new THREE.InstancedMesh(buoyGeometry(trivial ? gold : coral),
                new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), Math.max(count, 1));
            mesh.count = 0;
            mesh.userData.zeros = [];
            world.add(mesh);
            return mesh;
        });
    }

    add(zeros) {
        for (const zero of zeros) {
            if (this.loaded.has(zero)) continue;
            this.loaded.add(zero);
            const mesh = this.groups[zero.trivial ? 0 : 1];
            mesh.userData.zeros.push(zero);
        }
    }

    show(trivial, nontrivial) {
        this.groups[0].visible = trivial;
        this.groups[1].visible = nontrivial;
    }

    frame(camera, height) {
        const unit = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / height;
        const right = camera.matrixWorld.elements;
        const buoy = new THREE.Object3D();
        buoy.rotation.y = Math.atan2(-right[2], right[0]);
        const eye = new THREE.Vector3();
        for (const mesh of this.groups) {
            if (!mesh.visible) continue;
            mesh.count = mesh.userData.zeros.length;
            mesh.userData.zeros.forEach(({ re, im }, i) => {
                buoy.position.set(re, 0, -im);
                const distance = -eye.copy(buoy.position).applyMatrix4(camera.matrixWorldInverse).z;
                const pixel = Math.max(distance * unit, 1e-8);
                // Keep nearby flags compact and shrink distant rows before they overlap.
                const size = THREE.MathUtils.clamp(1.6 / pixel, 12, 36);
                buoy.scale.setScalar(pixel * Math.min(size, Math.max(21, 0.95 / pixel)));
                buoy.updateMatrix();
                mesh.setMatrixAt(i, buoy.matrix);
            });
            mesh.instanceMatrix.needsUpdate = true;
            mesh.boundingSphere = null;
        }
    }

    pick(ray) {
        const hit = ray.intersectObjects(this.groups.filter(mesh => mesh.visible), false)[0];
        return hit?.object.userData.zeros[hit.instanceId];
    }
}

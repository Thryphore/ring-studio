import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { buildRing } from "../src/ring-model.js";
import { defaults } from "../src/config.js";
import { MM_TO_WORLD } from "../src/gem-proportions.js";

function firstVisibleFace(mesh, origin, direction) {
  mesh.updateWorldMatrix(true, false);
  return new THREE.Raycaster(
    new THREE.Vector3(...origin),
    new THREE.Vector3(...direction),
  ).intersectObject(mesh)[0];
}

test("The near band surface hides the back surface for every profile and fit", () => {
  for (const bandStyle of ["Round", "Square"]) {
    for (const fit of ["Standard Fit", "Comfort Fit"]) {
      const band = buildRing({ ...defaults, bandStyle, fit }).children[0];
      const front = firstVisibleFace(band, [1.43, -0.25, 3], [0, 0, -1]);
      assert.ok(front, `${bandStyle}, ${fit}: visible front face`);
      assert.ok(
        front.point.z > 0.12,
        `${bandStyle}, ${fit}: the nearest surface is in front, not behind`,
      );
      assert.ok(front.face.normal.z > 0.6, "front normal faces the viewer");
      const outside = firstVisibleFace(band, [0, 5, 0], [0, -1, 0]);
      assert.ok(outside.point.y > 1.28, "the outer rim hides the inner rim");
      assert.ok(
        outside.face.normal.y > 0.6,
        "the outer normal faces away from the hole",
      );
    }
  }
});

test("A matching wedding band also has visible outward-facing surfaces", () => {
  const ring = buildRing({ ...defaults, wedding: true });
  const wedding = ring.children.at(-1);
  const front = firstVisibleFace(wedding, [1.43, -0.25, 3], [0, 0, -1]);
  assert.ok(front.point.z > wedding.position.z + 0.12);
  assert.ok(front.face.normal.z > 0.6);
});

test("The shank tapers toward the head without changing the finger bore or wedding band", () => {
  for (const bandStyle of ["Round", "Square"])
    for (const fit of ["Standard Fit", "Comfort Fit"]) {
      const state = { ...defaults, bandStyle, fit, width: 2, wedding: true };
      const ring = buildRing(state);
      const bore = ((11.63 + state.size * 0.8128) / 2) * MM_TO_WORLD;
      for (const band of [ring.children[0], ring.children.at(-1)]) {
        const vertices = band.geometry.attributes.position;
        const top = [],
          bottom = [];
        for (let i = 0; i < vertices.count; i++) {
          if (Math.abs(vertices.getX(i)) > 1e-6) continue;
          (vertices.getY(i) > -0.25 ? top : bottom).push(i);
        }
        const width = (section) =>
          2 * Math.max(...section.map((i) => vertices.getZ(i)));
        for (const section of [top, bottom]) {
          const inner = Math.min(
            ...section.map((i) => Math.abs(vertices.getY(i) + 0.25)),
          );
          assert.ok(Math.abs(inner - bore) < 1e-6);
        }
        const wedding = band === ring.children.at(-1);
        assert.ok(
          Math.abs(
            width(bottom) - (wedding ? 1.7 : state.width) * MM_TO_WORLD,
          ) < 1e-6,
        );
        if (wedding) assert.equal(width(top), width(bottom));
        else assert.ok(width(top) < width(bottom));
      }
    }
});

test("Polished band shading is continuous at both closed seams", () => {
  for (const bandStyle of ["Round", "Square"])
    for (const fit of ["Standard Fit", "Comfort Fit"])
      for (const width of [1.5, 4]) {
        const band = buildRing({ ...defaults, bandStyle, fit, width })
          .children[0];
        const positions = band.geometry.getAttribute("position");
        const normals = band.geometry.getAttribute("normal");
        const matching = new Map();
        const point = new THREE.Vector3(),
          normal = new THREE.Vector3();
        let seamVertices = 0;
        for (let i = 0; i < positions.count; i++) {
          point.fromBufferAttribute(positions, i);
          normal.fromBufferAttribute(normals, i);
          assert.ok(
            Math.abs(normal.length() - 1) < 0.0001,
            "finite unit normal",
          );
          const key = point
            .toArray()
            .map((v) => Math.round(v * 100000))
            .join(",");
          if (matching.has(key)) {
            assert.ok(
              normal.dot(matching.get(key)) > 0.9999,
              `${bandStyle}, ${fit}, ${width}: no lighting break at the seam`,
            );
            seamVertices++;
          } else matching.set(key, normal.clone());
        }
        assert.ok(seamVertices > 100, "both closed seams were checked");
      }
});

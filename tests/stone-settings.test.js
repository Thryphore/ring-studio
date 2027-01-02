import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createDiamondCut } from "../src/diamond.js";
import { defaults, shapes } from "../src/config.js";
import { buildRing } from "../src/ring-model.js";
import {
  MM_TO_WORLD,
  stoneScale,
  stoneDimensions,
  ringRadius,
  BAND_OUTER,
} from "../src/gem-proportions.js";
import {
  bezelGeometry,
  haloSeatGeometry,
  settingOutline,
  shoulderGeometry,
  prongAngles,
  settingSpecs,
} from "../src/setting-geometry.js";

test("Swept claws curl over the girdle and contact the actual crown", () => {
  for (const shape of shapes)
    for (const basket of ["None", "Basket"]) {
      const ring = buildRing({ ...defaults, shape, basket });
      const head = ring.children.find((o) => o.userData.isSetting);
      const stone = head.children.find((o) => o.userData.isCenterStone);
      const planes = stone.material.uniforms.uPlanes.value;
      const arms = head.children.filter((o) => o.userData.isProng);
      assert.equal(arms.length, 4);
      for (const arm of arms) {
        const curve = arm.geometry.parameters.path;
        const tip = curve.getPoint(1);
        const radius = (p) => Math.hypot(p.x, p.z);
        assert.ok(
          tip.y > 0 && radius(tip) < radius(curve.getPointAt(0.94)),
          shape,
        );
        const gap = Math.max(
          ...planes.map(
            (p) =>
              p.x * tip.x + p.y * tip.y + p.z * tip.z + p.w * stone.scale.x,
          ),
        );
        assert.ok(gap >= -1e-6 && gap < 0.006, `${shape} claw gap ${gap}`);
      }
    }
});

test("Prongs are uniform-gauge rods; only the tip differs between Claw, Petite Claw and Rounded", () => {
  const armsFor = (prongTips) => {
    const ring = buildRing({ ...defaults, prongTips });
    const head = ring.children.find((o) => o.userData.isSetting);
    return head.children.filter((o) => o.userData.isProng);
  };
  const ringRadiusAt = (arm, segment) => {
    const { path, tubularSegments, radialSegments } =
      arm.geometry.parameters;
    const center = path.getPointAt(segment / tubularSegments);
    const positions = arm.geometry.attributes.position;
    const p = new THREE.Vector3();
    let sum = 0;
    for (let j = 0; j <= radialSegments; j++) {
      p.fromBufferAttribute(positions, segment * (radialSegments + 1) + j);
      sum += p.distanceTo(center);
    }
    return sum / (radialSegments + 1);
  };
  const claw = armsFor("Claw");
  const petite = armsFor("Petite Claw");
  const rounded = armsFor("Rounded");
  assert.equal(claw.length, 4);
  assert.equal(petite.length, 4);
  assert.equal(rounded.length, 4);
  // Mid-prong (u = 0.5, before any tip shaping) must be the same body
  // gauge for every tip style, including Petite.
  const mid = claw.map((arm) => ringRadiusAt(arm, 48));
  for (const arm of [...petite, ...rounded])
    assert.ok(
      Math.abs(ringRadiusAt(arm, 48) - mid[0]) < 1e-6,
      `mid-prong gauge changed with tip style: ${ringRadiusAt(arm, 48)} vs ${mid[0]}`,
    );
  // The root (u = 0.125) starts at the full body gauge too — no root
  // flare, so the arm emerges from the shank at the reference's uniform
  // thickness and only the tip is ever shaped.
  for (const arm of [...claw, ...petite, ...rounded])
    assert.ok(
      Math.abs(ringRadiusAt(arm, 12) - mid[0]) < 1e-6,
      `root gauge ${ringRadiusAt(arm, 12)} should equal mid-prong gauge ${mid[0]}`,
    );
  // Only the very end differs: Petite pinches to a smaller point than
  // Claw, and Rounded necks to its tip radius (larger than a claw point).
  const end = (arms) => arms.map((arm) => ringRadiusAt(arm, 96));
  assert.ok(end(petite).every((r) => r < end(claw)[0] * 0.8), "Petite tip not smaller");
  assert.ok(
    end(rounded).every((r) => r > end(claw)[0] && r < mid[0]),
    "Rounded tip should neck from the body to the tip radius",
  );
  // The claw end stays blunt and rounded — about a third of the body
  // gauge, not a needle — so the cap reads as a soft polished bead
  // on the crown. Petite keeps the same blunt end ratio on its
  // smaller tip radius.
  assert.ok(
    end(claw).every((r) => r > mid[0] * 0.28),
    `Claw point ${end(claw)[0]} should stay blunt vs body gauge ${mid[0]}`,
  );
  assert.ok(
    end(petite).every((r) => r > mid[0] * 0.18),
    `Petite point ${end(petite)[0]} should stay blunt vs body gauge ${mid[0]}`,
  );
});

test("The halo channel has a broad upward-facing seat and the basket leaves the culet open", () => {
  const channel = new THREE.Mesh(
    haloSeatGeometry(settingOutline("Round", 0.6), 0.06, false),
    new THREE.MeshBasicMaterial(),
  );
  for (const x of [0.56, 0.6, 0.64]) {
    const hit = new THREE.Raycaster(
      new THREE.Vector3(x, 1, 0),
      new THREE.Vector3(0, -1, 0),
    ).intersectObject(channel)[0];
    assert.ok(hit && hit.point.y > 0 && hit.face.normal.y > 0);
  }
  const ring = buildRing({ ...defaults, basket: "Basket" });
  const head = ring.children.find((o) => o.userData.isSetting);
  const foot = head.children.find((o) => o.userData.isMount);
  ring.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(foot, true);
  const band = new THREE.Box3().setFromObject(ring.children[0], true);
  // Deep seat: the foot is embedded in the upper shank, its top just
  // below the band surface rather than straddling it.
  assert.ok(bounds.min.y < band.max.y && bounds.max.y > band.max.y - 0.04);
  const axis = new THREE.Raycaster(head.position, new THREE.Vector3(0, -1, 0));
  assert.equal(axis.intersectObject(foot).length, 0);
});

test("Open solitaire prong roots are covered by the band while the pavilion stays clear", () => {
  const p = new THREE.Vector3();
  for (const shape of shapes)
    for (const carat of [0.5, 5])
      for (const prongCount of ["4 Classic", "4 Compass", "6 Prong"]) {
        const ring = buildRing({ ...defaults, shape, carat, prongCount });
        ring.updateMatrixWorld(true);
        const band = ring.children[0];
        band.geometry.computeBoundingBox();
        const bandTop = band.geometry.boundingBox.max.y;
        const shankVolume = new THREE.Mesh(
          band.geometry,
          new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
        );
        shankVolume.matrixWorld.copy(band.matrixWorld);
        const head = ring.children.find((o) => o.userData.isSetting);
        const stone = head.children.find((o) => o.userData.isCenterStone);
        const diamondBounds = new THREE.Box3().setFromObject(stone, true);
        assert.ok(
          diamondBounds.min.y > bandTop + 0.12,
          `${shape}: culet clearance`,
        );
        assert.ok(
          !ring.children.some((o) => o.userData.isMount),
          "No separate pedestal",
        );
        const arms = head.children.filter((o) => o.userData.isSolitaireProng);
        assert.equal(arms.length, prongAngles(shape, prongCount).length);
        for (const arm of arms) {
          const vertices = arm.geometry.attributes.position;
          // These arms have uncapped roots. Every point on their starting
          // section must be inside the actual shank, including its rounded
          // sides. Band width alone is not a limit on the V's sideways flare.
          for (let i = 0; i <= arm.geometry.parameters.radialSegments; i++) {
            p.fromBufferAttribute(vertices, i).applyMatrix4(arm.matrixWorld);
            const hits = new THREE.Raycaster(
              p,
              new THREE.Vector3(0.17, 0.97, 0.11).normalize(),
            )
              .intersectObject(shankVolume)
              .filter(
                (hit, j, all) =>
                  j === 0 ||
                  Math.abs(hit.distance - all[j - 1].distance) > 0.00001,
              );
            assert.equal(
              hits.length % 2,
              1,
              `${shape}, ${carat}, ${prongCount}: exposed prong root`,
            );
          }
        }
        shankVolume.material.dispose();
      }
});

test("Every cut is closed and its optical planes contain the rendered stone", () => {
  const p = new THREE.Vector3();
  for (const shape of shapes) {
    const cut = createDiamondCut(shape, "#f0c562");
    cut.geometry.computeBoundingBox();
    const bounds = cut.geometry.boundingBox.getSize(new THREE.Vector3());
    const planes = cut.material.uniforms.uPlanes.value;
    assert.ok(
      bounds.y > 0.7 && planes.length >= 30 && planes.length <= 100,
      shape,
    );
    const vertices = cut.geometry.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      p.fromBufferAttribute(vertices, i);
      for (const plane of planes)
        assert.ok(
          plane.x * p.x + plane.y * p.y + plane.z * p.z + plane.w < 0.00001,
          `${shape}: ray volume matches facets`,
        );
    }
    const actual = bounds.multiplyScalar(stoneScale(shape, 1) / MM_TO_WORLD);
    const stated = stoneDimensions(shape, 1);
    assert.ok(
      Math.abs(actual.x - stated.width) / stated.width < 0.03,
      `${shape}: width`,
    );
    assert.ok(
      Math.abs(actual.z - stated.length) / stated.length < 0.03,
      `${shape}: length`,
    );
    assert.ok(
      Math.abs(actual.y - stated.height) / stated.height < 0.005,
      `${shape}: depth`,
    );
  }
});

test("The round benchmark has a full brilliant depth and size follows carat volume", () => {
  const one = stoneDimensions("Round", 1);
  assert.equal(one.width, 6.5);
  assert.ok(one.height / one.width > 0.6 && one.height / one.width < 0.64);
  for (const shape of shapes) {
    const small = stoneDimensions(shape, 0.5),
      large = stoneDimensions(shape, 4);
    assert.ok(Math.abs(large.width / small.width - 2) < 1e-8);
    assert.ok(Math.abs(large.height / small.height - 2) < 1e-8);
  }
});

test("Small, large and multiple stones clear the curved surface of the band", () => {
  const p = new THREE.Vector3();
  for (const shape of shapes)
    for (const carat of [0.5, 5])
      for (const stoneCount of [1, 2, 3]) {
        const ring = buildRing({
          ...defaults,
          shape,
          carat,
          stoneCount,
          secondShape: shape,
          secondCarat: carat,
          thirdShape: "Round",
          thirdCarat: 0.5,
        });
        ring.updateMatrixWorld(true);
        ring.children[0].geometry.computeBoundingBox();
        const bandTop = ring.children[0].geometry.boundingBox.max.y;
        let centers = 0;
        ring.traverse((o) => {
          if (!o.userData.isCenterStone) return;
          centers++;
          const vertices = o.geometry.attributes.position;
          for (let i = 0; i < vertices.count; i++) {
            p.fromBufferAttribute(vertices, i).applyMatrix4(o.matrixWorld);
            // Side stones sit lower on the curved shank. The actual radial
            // surface, rather than its global top, determines an intersection.
            assert.ok(
              Math.abs(p.z) > (defaults.width * MM_TO_WORLD) / 2 + 0.01 ||
                Math.hypot(p.x, p.y + 0.25) >= bandTop + 0.25 + 0.005,
              `${shape}, ${carat}, ${stoneCount}: pavilion intersects the curved band`,
            );
          }
        });
        assert.equal(centers, stoneCount);
      }
});

test("Halo diamonds remain separated around round, long and pointed cuts", () => {
  for (const shape of shapes)
    for (const carat of [0.5, 5]) {
      const ring = buildRing({ ...defaults, shape, carat, basket: "Halo" });
      const head = ring.children.find((o) => o.userData.isSetting);
      const melee = head.children.filter(
        (o) => o.userData.isGem && !o.userData.isCenterStone,
      );
      assert.ok(melee.length >= 8);
      for (let i = 0; i < melee.length; i++) {
        const a = melee[i],
          b = melee[(i + 1) % melee.length];
        assert.ok(
          a.position.distanceTo(b.position) > a.scale.x + b.scale.x,
          `${shape}, ${carat}: overlapping halo stones`,
        );
      }
    }
});

test("The halo ring sits at the hidden halo's pavilion height, not up at the girdle", () => {
  for (const shape of shapes)
    for (const stoneCount of [1, 2, 3])
      for (const basket of ["Halo", "Hidden halo"]) {
        const state = {
          ...defaults,
          shape,
          carat: 1.5,
          stoneCount,
          secondShape: shape,
          secondCarat: 1,
          thirdShape: "Round",
          thirdCarat: 0.5,
          basket,
        };
        const ring = buildRing(state);
        const head = ring.children.find((o) => o.userData.isSetting);
        const melee = head.children.filter(
          (o) => o.userData.isGem && !o.userData.isCenterStone,
        );
        assert.ok(melee.length >= 8, `${basket}, ${shape}: halo stones`);
        const spec = settingSpecs(
          state,
          ringRadius(state.size) - 0.25 + BAND_OUTER,
        )[0];
        for (const stone of melee)
          assert.ok(
            Math.abs(stone.position.y / spec.depth + 0.34) < 1e-9,
            `${basket}, ${shape}, ${stoneCount}: halo stone at ` +
              `${(stone.position.y / spec.depth).toFixed(3)} of depth`,
          );
      }
});


test("The solid bezel has visible outer and inner walls", () => {
  const bezel = new THREE.Mesh(
    bezelGeometry("Round", 0.5, 0.45),
    new THREE.MeshBasicMaterial(),
  );
  bezel.updateMatrixWorld(true);
  const outside = new THREE.Raycaster(
    new THREE.Vector3(2, -0.05, 0),
    new THREE.Vector3(-1, 0, 0),
  ).intersectObject(bezel)[0];
  const inside = new THREE.Raycaster(
    new THREE.Vector3(0, -0.05, 0),
    new THREE.Vector3(1, 0, 0),
  ).intersectObject(bezel)[0];
  assert.ok(outside && outside.point.x > 0.54 && outside.face.normal.x > 0.7);
  assert.ok(inside && inside.point.x < 0.51 && inside.face.normal.x < -0.7);
});

test("Halo and bezel heads have room in two and three stone layouts", () => {
  for (const basket of ["Halo", "Bezel"])
    for (const stoneCount of [2, 3])
      for (const shape of shapes) {
        const ring = buildRing({
          ...defaults,
          basket,
          stoneCount,
          shape,
          carat: 3,
          secondShape: shape,
          secondCarat: 1,
          thirdShape: "Round",
          thirdCarat: 0.5,
        });
        ring.updateMatrixWorld(true);
        const bounds = ring.children
          .filter((o) => o.userData.isSetting)
          .map((o) => new THREE.Box3().setFromObject(o, true))
          .sort((a, b) => a.min.x - b.min.x);
        for (let i = 1; i < bounds.length; i++)
          assert.ok(
            bounds[i].min.x > bounds[i - 1].max.x,
            `${basket}, ${stoneCount}, ${shape}: colliding heads`,
          );
      }
});

test("Tapered cathedral shoulders have outward-facing polished surfaces", () => {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.5, 0),
    new THREE.Vector3(0, 1, 0),
  ]);
  const shoulder = new THREE.Mesh(
    shoulderGeometry(curve, 0.14),
    new THREE.MeshBasicMaterial(),
  );
  shoulder.updateMatrixWorld(true);
  const front = new THREE.Raycaster(
    new THREE.Vector3(1, 0.5, 0),
    new THREE.Vector3(-1, 0, 0),
  ).intersectObject(shoulder)[0];
  assert.ok(front && front.point.x > 0.04 && front.face.normal.x > 0.7);
});

test("Complete cathedral designs build for every head and stone count", () => {
  for (const basket of ["None", "Basket", "Halo", "Hidden halo", "Bezel"])
    for (const stoneCount of [1, 2, 3]) {
      const ring = buildRing({
        ...defaults,
        cathedral: "Cathedral",
        basket,
        stoneCount,
        shape: "Emerald",
        carat: 3,
      });
      assert.equal(
        ring.children.filter((o) => o.userData.isSetting).length,
        stoneCount,
      );
      ring.traverse((o) => {
        if (!o.isMesh) return;
        for (const value of o.geometry.attributes.position.array)
          assert.ok(
            Number.isFinite(value),
            `${basket}, ${stoneCount}: invalid surface`,
          );
      });
    }
});

test("gallery collet appears for basket, cathedral and 6-prong settings, not plain None or Bezel", () => {
  const count = (state) => {
    let n = 0;
    buildRing(state).traverse((o) => {
      if (o.isMesh && o.userData.isCollet) n++;
    });
    return n;
  };
  assert.ok(count({ ...defaults, basket: "Basket" }) >= 2);
  assert.ok(count({ ...defaults, basket: "None", cathedral: "Cathedral" }) >= 2);
  assert.ok(count({ ...defaults, basket: "None", prongCount: "6 Prong" }) >= 2);
  assert.equal(count({ ...defaults, basket: "None", prongCount: "4 Classic" }), 0);
  assert.equal(count({ ...defaults, basket: "Bezel" }), 0);
});



test("collet stays inside the stone outline and bearing inside the band", () => {
  const localExtent = (mesh) => {
    mesh.updateMatrix();
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrix);
    return {
      x: Math.max(Math.abs(box.min.x), Math.abs(box.max.x)),
      z: Math.max(Math.abs(box.min.z), Math.abs(box.max.z)),
    };
  };
  for (const shape of shapes) {
    for (const basket of ["Basket", "Halo", "Hidden halo"]) {
      const state = { ...defaults, shape, basket, carat: 1.5 };
      const ring = buildRing(state);
      const head = ring.children.find((o) => o.userData.isSetting);
      const spec = settingSpecs(
        state,
        ringRadius(state.size) - 0.25 + BAND_OUTER,
      )[0];
      const collets = head.children.filter(
        (o) => o.isMesh && o.userData.isCollet,
      );
      const gallery = collets.find((o) => o.geometry.parameters?.radius > 0.2);
      const bearing = collets.find((o) => o !== gallery);
      const g = localExtent(gallery);
      const b = localExtent(bearing);
      const bandHalf = (state.width * MM_TO_WORLD) / 2;
      assert.ok(
        g.x < spec.halfWidth && g.z < spec.halfLength,
        `${shape}/${basket}: gallery collet ${g.x.toFixed(3)},${g.z.toFixed(3)} ` +
          `exceeds girdle ${spec.halfWidth.toFixed(3)},${spec.halfLength.toFixed(3)}`,
      );
      assert.ok(
        b.x < bandHalf && b.z < bandHalf,
        `${shape}/${basket}: bearing ${b.x.toFixed(3)} exceeds band half-width ${bandHalf.toFixed(3)}`,
      );
    }
  }
});

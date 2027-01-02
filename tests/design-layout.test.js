import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  defaults,
  applyStyle,
  ringName,
  sanitize,
  syncMatchingStone,
} from "../src/config.js";
import { buildRing } from "../src/ring-model.js";
import { settingSpecs } from "../src/setting-geometry.js";

test("Full Pavé carries a hidden gallery and resets cleanly when changing styles", () => {
  const full = applyStyle(defaults, "Full Pavé");
  assert.equal(full.basket, "Hidden halo");
  assert.equal(full.prongPave, "Pavé");
  assert.equal(full.paveCoverage, "Full band");
  assert.equal(ringName(sanitize(full)), "The Round Full Pavé");
  assert.deepEqual(applyStyle(full, "Solitaire"), defaults);
});

test("Halo stones sit below the girdle and the hidden row faces outward", () => {
  for (const style of ["Halo", "Hidden Halo"]) {
    const ring = buildRing(applyStyle(defaults, style));
    const head = ring.children.find((o) => o.userData.isSetting);
    const row = head.children.filter(
      (o) => o.userData.isGem && !o.userData.isCenterStone,
    );
    assert.ok(row.length > 8);
    for (const stone of row) {
      assert.ok(stone.position.y < 0);
      const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(stone.quaternion);
      assert.ok(style === "Halo" ? normal.y > 0.99 : normal.y < 0.25);
    }
  }
});

test("Toi et Moi stones sit side by side on the same centerline", () => {
  for (const carat of [0.5, 1, 2, 5]) {
    const state = applyStyle({ ...defaults, carat }, "Toi et Moi");
    const [a, b] = settingSpecs(state, 1.36);
    const span = a.halfWidth + b.halfWidth;
    assert.equal(a.position.y, b.position.y);
    assert.equal(a.position.z, 0);
    assert.equal(b.position.z, 0);
    assert.ok(Math.abs(a.tilt - THREE.MathUtils.degToRad(12)) < 1e-10);
    assert.ok(Math.abs(b.tilt + THREE.MathUtils.degToRad(12)) < 1e-10);
    assert.equal(a.position.x, -b.position.x);
    assert.ok(b.position.x - a.position.x > span);
  }
});

test("Multi-stone settings meet the shank without crossbars between baskets", () => {
  for (const label of ["Toi et Moi", "Three Stone"]) {
    const state = applyStyle(defaults, label);
    const ring = buildRing(state);
    ring.updateMatrixWorld(true);
    const [band, ...parts] = ring.children;
    const heads = parts.filter((o) => o.userData.isSetting);
    const shoulders = parts.filter((o) => o.userData.isShoulder);
    assert.ok(band.isMesh);
    assert.equal(heads.length, state.stoneCount);
    assert.equal(shoulders.length, state.stoneCount === 3 ? 2 : 0);
    assert.equal(parts.length, heads.length + shoulders.length);
    const centerlineRadii = (mesh) => {
      const vertices = mesh.geometry.attributes.position;
      const radii = [];
      for (let i = 0; i < vertices.count; i++) {
        const p = mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(vertices, i));
        if (Math.abs(p.z) < 1e-6) radii.push(Math.hypot(p.x, p.y + 0.25));
      }
      return radii;
    };
    const outside = Math.max(...centerlineRadii(band));
    for (const head of heads) {
      assert.ok(head.userData.isSetting);
      const foot = head.children.find((o) => o.userData.isMount);
      const rim = centerlineRadii(foot);
      assert.ok(Math.min(...rim) < outside && Math.max(...rim) > outside);
    }
  }
});

test("Three-stone presets have a prominent center, balanced small sides, and supported settings", () => {
  for (const carat of [0.5, 1, 2, 5]) {
    const state = applyStyle({ ...defaults, carat }, "Three Stone");
    assert.equal(state.secondCarat, state.thirdCarat);
    assert.ok(state.secondCarat < state.carat);
    assert.equal(state.basket, "Basket");
    assert.equal(state.cathedral, "Cathedral");
    const ring = buildRing(state);
    const heads = ring.children.filter((o) => o.userData.isSetting);
    assert.ok(heads[0].position.y > heads[1].position.y);
    assert.ok(heads[0].position.y > heads[2].position.y);
    assert.equal(heads[1].position.x, -heads[2].position.x);
    assert.equal(heads[1].rotation.z, -heads[2].rotation.z);
    assert.ok(heads[1].rotation.z > 0.5);
    for (const head of heads) {
      const mount = head.children.find((o) => o.userData.isMount);
      const height = new THREE.Box3()
        .setFromObject(mount)
        .getSize(new THREE.Vector3()).y;
      assert.ok(
        height < 0.2,
        `${carat} ct: tall unsupported pedestal (${height})`,
      );
    }
  }
});

test("Automatic side stones follow center size and matching sides, while independent choices survive saving", () => {
  let state = applyStyle({ ...defaults, carat: 1 }, "Three Stone");
  assert.equal(state.secondCarat, 0.3);
  state.carat = 2;
  syncMatchingStone(state);
  assert.equal(state.secondCarat, 0.6);
  state.secondShape = "Pear";
  state.secondCarat = 0.4;
  state.secondStoneCustomized = true;
  syncMatchingStone(state);
  assert.equal(state.thirdShape, "Pear");
  assert.equal(state.thirdCarat, 0.4);
  state.thirdShape = "Emerald";
  state.thirdCarat = 0.25;
  state.thirdStoneCustomized = true;
  state = sanitize(JSON.parse(JSON.stringify(state)));
  assert.equal(state.secondCarat, 0.4);
  assert.equal(state.thirdCarat, 0.25);
  assert.equal(state.thirdShape, "Emerald");
  state.thirdStoneCustomized = false;
  syncMatchingStone(state);
  assert.equal(state.thirdShape, "Pear");
});

test("Legacy automatic trilogy defaults are balanced without replacing explicit independent stones", () => {
  const legacy = sanitize({
    stoneCount: 3,
    carat: 0.5,
    secondShape: "Round",
    secondCarat: 0.5,
    thirdCarat: 0.5,
    basket: "None",
  });
  assert.equal(legacy.secondCarat, 0.15);
  assert.equal(legacy.thirdCarat, 0.15);
  assert.equal(legacy.basket, "Basket");
  const custom = sanitize({
    stoneCount: 3,
    carat: 1,
    secondShape: "Oval",
    secondCarat: 0.7,
    thirdShape: "Pear",
    thirdCarat: 0.4,
  });
  assert.equal(custom.secondShape, "Oval");
  assert.equal(custom.secondCarat, 0.7);
  assert.equal(custom.thirdShape, "Pear");
  assert.equal(custom.thirdCarat, 0.4);
});

test("Toi et Moi stones share one girdle-center height and lean outward 12 degrees", () => {
  const base = sanitize({
    stoneCount: 2,
    shape: "Round",
    carat: 1,
    secondShape: "Emerald",
    secondCarat: 0.5,
    secondStoneCustomized: true,
  });
  for (const stoneElevation of ["Tiered", "Level set"]) {
    const pair = settingSpecs({ ...base, stoneElevation }, 1.4);
    assert.equal(pair[0].position.y, pair[1].position.y);
    assert.ok(Math.abs(pair[0].tilt - THREE.MathUtils.degToRad(12)) < 1e-10);
    assert.ok(Math.abs(pair[1].tilt + THREE.MathUtils.degToRad(12)) < 1e-10);
    assert.equal(pair[0].twist, 0);
    assert.equal(pair[1].twist, 0);
  }
});

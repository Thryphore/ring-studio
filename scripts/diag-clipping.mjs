import * as THREE from "three";
import { defaults } from "../src/config.js";
import { buildRing } from "../src/ring-model.js";

// Replicate armRadius() from ring-model.js (claw taper only; Rounded/Tab
// neck is also included for completeness).
const clawEnd = 0.35;
function armRadius(u, body, tip, length, claw) {
  const remaining = (1 - u) * length;
  if (claw)
    return body * THREE.MathUtils.lerp(
      (tip * clawEnd) / body,
      1,
      THREE.MathUtils.smoothstep(remaining, 0, tip * 5.5),
    );
  return THREE.MathUtils.lerp(body, tip, THREE.MathUtils.smoothstep(u, 0.86, 1));
}

function analyze(label, state) {
  const merged = { ...defaults, ...state };
  const ring = buildRing(merged);
  ring.updateMatrixWorld(true);
  const heads = ring.children.filter((o) => o.userData.isSetting);
  let worst = { clear: Infinity, where: "" };
  let worstPair = { gap: Infinity, where: "" };
  for (const head of heads) {
    const stone = head.children.find((o) => o.userData.isCenterStone);
    const planes = stone.material.uniforms.uPlanes.value;
    const arms = head.children.filter((o) => o.userData.isProng);
    const single = heads.length === 1;
    const trilogy = heads.length === 3;
    const prongScale = THREE.MathUtils.clamp(
      Math.sqrt(stone.scale.x / 0.53),
      0.65,
      1.3,
    );
    const body = (single || trilogy ? 0.082 : 0.065) * prongScale;
    const claw =
      merged.prongTips === "Claw" || merged.prongTips === "Petite Claw";
    const tip =
      (single || trilogy
        ? merged.prongTips === "Petite Claw"
          ? 0.031
          : 0.048
        : merged.prongTips === "Petite Claw"
          ? 0.026
          : 0.036) * prongScale;
    const samples = arms.map((arm) => {
      const curve = arm.geometry.parameters.path;
      const pts = [];
      for (let i = 0; i <= 400; i++) {
        const u = i / 400;
        const p = curve.getPointAt(u);
        pts.push({ u, p, r: armRadius(u, body, tip, curve.getLength(), claw) });
      }
      return { curve, pts };
    });
    for (const [ai, { curve, pts }] of samples.entries()) {
      for (const { u, p, r } of pts) {
        // Planes are half-spaces: inside the stone = all values negative.
        // The nearest facet is the maximum; >0 means outside, <0 inside.
        let best = -Infinity, bi = -1;
        planes.forEach((pl, i) => {
          const d = pl.x * p.x + pl.y * p.y + pl.z * p.z + pl.w * stone.scale.x;
          if (d > best) { best = d; bi = i; }
        });
        const clear = best - r;
        if (clear < worst.clear)
          worst = {
            clear,
            where: `${label} head#${heads.indexOf(head)} prong#${ai} u=${u.toFixed(3)} plane#${bi} (y=${planes[bi].y.toFixed(3)}) p=(${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}) r=${r.toFixed(4)} planeDist=${best.toFixed(4)}`,
          };
      }
      // tip cap embed: cap sphere radius tip*(claw?clawEnd:1) at curve end
      const end = curve.getPointAt(1);
      const capR = tip * (claw ? clawEnd : 1);
      const dEnd = Math.max(
        ...planes.map((pl) => pl.x * end.x + pl.y * end.y + pl.z * end.z + pl.w * stone.scale.x),
      );
      console.log(
        `  ${label} prong#${ai}: tip planeDist=${dEnd.toFixed(4)} capR=${capR.toFixed(4)} capEmbed=${(capR - dEnd).toFixed(4)}`,
      );
    }
    // prong-to-prong: min centerline distance minus both radii.
    // Roots (u < 0.15) merge inside the shank by design; only flag above.
    for (let i = 0; i < samples.length; i++)
      for (let j = i + 1; j < samples.length; j++)
        for (const a of samples[i].pts)
          for (const b of samples[j].pts) {
            if (a.u < 0.15 || b.u < 0.15) continue;
            const gap = a.p.distanceTo(b.p) - a.r - b.r;
            if (gap < worstPair.gap)
              worstPair = { gap, where: `${label} prongs ${i}/${j} u=${a.u.toFixed(2)}/${b.u.toFixed(2)}` };
          }
  }
  console.log(
    `WORST stone clearance ${label}: ${worst.clear.toFixed(4)} @ ${worst.where}`,
  );
  console.log(
    `WORST prong-prong gap ${label}: ${worstPair.gap.toFixed(4)} @ ${worstPair.where}`,
  );
  return worst;
}

analyze("default Claw", {});
analyze("Petite Claw", { prongTips: "Petite Claw" });
analyze("Rounded", { prongTips: "Rounded" });
analyze("Tab", { prongTips: "Tab" });
analyze("Basket Claw", { basket: "Basket" });
analyze("Halo Claw", { basket: "Halo" });
analyze("6 Prong", { prongCount: "6 Prong" });
analyze("Oval", { shape: "Oval" });
analyze("Marquise", { shape: "Marquise" });
analyze("Trilogy", { stoneCount: 3 });
analyze("Toi et Moi", { stoneCount: 2, basket: "Basket" });

// --- Profile dump: default Claw, prong #0 ---
{
  const ring = buildRing({ ...defaults });
  ring.updateMatrixWorld(true);
  const head = ring.children.find((o) => o.userData.isSetting);
  const stone = head.children.find((o) => o.userData.isCenterStone);
  const planes = stone.material.uniforms.uPlanes.value;
  const arm = head.children.filter((o) => o.userData.isProng)[0];
  const curve = arm.geometry.parameters.path;
  const prongScale = THREE.MathUtils.clamp(
    Math.sqrt(stone.scale.x / 0.53),
    0.65,
    1.3,
  );
  const body = 0.082 * prongScale;
  const tip = 0.048 * prongScale;
  console.log("\nPROFILE default Claw prong#0 (clearance = planeDist - r):");
  console.log("  u     y       rad     r       planeDist  clear   planeY");
  for (let i = 0; i <= 40; i++) {
    const u = i / 40;
    const p = curve.getPointAt(u);
    const r = armRadius(u, body, tip, curve.getLength(), true);
    let best = -Infinity, by = 0;
    for (const pl of planes) {
      const d = pl.x * p.x + pl.y * p.y + pl.z * p.z + pl.w * stone.scale.x;
      if (d > best) { best = d; by = pl.y; }
    }
    console.log(
      `  ${u.toFixed(2)}  ${p.y.toFixed(4)}  ${Math.hypot(p.x, p.z).toFixed(4)}  ${r.toFixed(4)}  ${best.toFixed(4)}   ${(best - r).toFixed(4)}  ${by.toFixed(3)}`,
    );
  }
  // Prong-prong separation vs u (adjacent pair, all prongs at same u)
  const arms = head.children.filter((o) => o.userData.isProng);
  console.log("\nProng-prong gap vs u (min over adjacent pairs, same-u):");
  for (let i = 0; i <= 20; i++) {
    const u = i / 20;
    const pts = arms.map((a) => a.geometry.parameters.path.getPointAt(u));
    let min = Infinity;
    for (let k = 0; k < pts.length; k++)
      min = Math.min(min, pts[k].distanceTo(pts[(k + 1) % pts.length]));
    const r = armRadius(u, body, tip, curve.getLength(), true);
    console.log(`  u=${u.toFixed(2)} y=${pts[0].y.toFixed(4)} centerlineDist=${min.toFixed(4)} gap=${(min - 2 * r).toFixed(4)}`);
  }
  // Band top in head space: head.position.y minus bandTop+lift
  console.log("\nhead.position.y =", head.position.y.toFixed(4));
}

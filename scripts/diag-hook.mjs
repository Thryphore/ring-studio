import * as THREE from "three";
import { defaults } from "../src/config.js";
import { buildRing } from "../src/ring-model.js";

// Fine-grained tangent-angle scan: report the largest unwrapped turn between
// consecutive samples (N=200) and where it happens, for each tip style.
for (const prongTips of ["Claw", "Petite Claw", "Rounded", "Tab"]) {
  const ring = buildRing({ ...defaults, prongTips });
  const head = ring.children.find((o) => o.userData.isSetting);
  const arm = head.children.filter((o) => o.userData.isProng)[0];
  const curve = arm.geometry.parameters.path;
  let prev = null, maxTurn = 0, maxAt = 0, endAng = 0;
  for (let i = 0; i <= 200; i++) {
    const u = i / 200;
    const p = curve.getPointAt(u);
    const t = curve.getTangentAt(u);
    const radial = new THREE.Vector3(p.x, 0, p.z).normalize();
    let ang = (Math.atan2(t.y, t.dot(radial)) * 180) / Math.PI;
    if (prev !== null) {
      let d = ang - prev;
      while (d > 180) d -= 360;
      while (d < -180) d += 360;
      if (Math.abs(d) > maxTurn) { maxTurn = Math.abs(d); maxAt = u; }
    }
    prev = ang; endAng = ang;
  }
  console.log(`${prongTips}: max turn ${maxTurn.toFixed(2)} deg per 1/200 step @ u=${maxAt.toFixed(3)}, end tangent ${endAng.toFixed(1)} deg`);
}

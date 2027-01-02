import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { createDiamondCut, diamondOutline } from "./diamond.js";
import { metalColors } from "./config.js";
import { createDiamondGlints } from "./diamond-glints.js";
import { createMetalMaterial } from "./metal-finish.js";
import {
  MM_TO_WORLD,
  BAND_OUTER,
  BAND_INNER,
  ringRadius,
} from "./gem-proportions.js";
import {
  settingOutline,
  outlineLength,
  settingSpecs,
  bezelGeometry,
  basketFootGeometry,
  haloSeatGeometry,
  prongPath,
  prongAngles,
  shoulderGeometry,
  shoulderThickness,
} from "./setting-geometry.js";

// Saturated yellow-alloy tints keep gold warm through the studio reflections.
// Interface swatches remain independent of their 3D finish.
const polishedMetalColors = {
  ...metalColors,
  "14k Yellow": "#ffd06a",
  "18k Yellow": "#ffc349",
  "14k Rose": "#edc7b5",
  "18k Rose": "#ecc1ab",
  "14k White": "#e6e7e5",
  "18k White": "#e0e2e1",
  Platinum: "#d4d7d6",
};

const up = new THREE.Vector3(0, 1, 0);
const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);

function bandProfile(state, width = state.width) {
  const shape = new THREE.Shape();
  const outer = BAND_OUTER,
    inner = BAND_INNER,
    lip = inner + (state.fit === "Standard Fit" ? 0.008 : 0),
    halfWidth = (width * MM_TO_WORLD) / 2;
  shape.moveTo(outer, 0);
  if (state.bandStyle === "Square") {
    const rx = 0.036,
      rz = Math.min(0.034, halfWidth * 0.24),
      k = 0.5522847498;
    shape.lineTo(outer, halfWidth - rz);
    shape.bezierCurveTo(
      outer,
      halfWidth - rz + k * rz,
      outer - rx + k * rx,
      halfWidth,
      outer - rx,
      halfWidth,
    );
    shape.lineTo(inner + rx, halfWidth);
    shape.bezierCurveTo(
      inner + rx - k * rx,
      halfWidth,
      lip,
      halfWidth - rz + k * rz,
      lip,
      halfWidth - rz,
    );
    innerFace(halfWidth - rz);
    shape.bezierCurveTo(
      lip,
      -halfWidth + rz - k * rz,
      inner + rx - k * rx,
      -halfWidth,
      inner + rx,
      -halfWidth,
    );
    shape.lineTo(outer - rx, -halfWidth);
    shape.bezierCurveTo(
      outer - rx + k * rx,
      -halfWidth,
      outer,
      -halfWidth + rz - k * rz,
      outer,
      -halfWidth + rz,
    );
    shape.lineTo(outer, 0);
  } else {
    // Rounded, nearly square shoulders give the polished band a broad
    // highlight, while the inner contour still follows the selected fit.
    // The wider outer shoulder softens the rollover so the gold catches
    // broader studio highlights.
    const outerShoulder = 0.15;
    const outerFullness = 0.72;
    shape.bezierCurveTo(
      outer,
      halfWidth * outerFullness,
      outerShoulder,
      halfWidth,
      0.05,
      halfWidth,
    );
    shape.bezierCurveTo(
      -0.04,
      halfWidth,
      lip,
      halfWidth * 0.94,
      lip,
      halfWidth * 0.78,
    );
    innerFace(halfWidth * 0.78);
    shape.bezierCurveTo(
      lip,
      -halfWidth * 0.94,
      -0.04,
      -halfWidth,
      0.05,
      -halfWidth,
    );
    shape.bezierCurveTo(
      outerShoulder,
      -halfWidth,
      outer,
      -halfWidth * outerFullness,
      outer,
      0,
    );
  }
  return shape;

  function innerFace(edge) {
    if (state.fit === "Comfort Fit") {
      shape.bezierCurveTo(
        inner,
        edge * 0.58,
        inner - 0.018,
        edge * 0.45,
        inner - 0.018,
        0,
      );
      shape.bezierCurveTo(
        inner - 0.018,
        -edge * 0.45,
        inner,
        -edge * 0.58,
        inner,
        -edge,
      );
    } else {
      // Ease the two edges into a flat central sizing surface.
      shape.quadraticCurveTo(inner, edge * 0.82, inner, edge * 0.56);
      shape.lineTo(inner, -edge * 0.56);
      shape.quadraticCurveTo(inner, -edge * 0.82, lip, -edge);
    }
  }
}

function bandSection(state, angle, wedding) {
  if (wedding) return { lift: 0, widthScale: 1 };
  const distance = Math.acos(Math.cos(angle));
  const taper = 1 - THREE.MathUtils.smoothstep(distance, 0, 0.9);
  const reduction = state.paveStyle === "Petite French" ? 0.04 : 0.075;
  const widthScale = 1 - Math.min(reduction, 1 - 1.42 / state.width) * taper;
  // Raise only the outside into the setting's foot. Keep the finger bore
  // circular, and leave the sides of multi-stone heads on their local arcs.
  const rise = 0.032;
  const lift =
    state.stoneCount === 1
      ? rise * (1 - THREE.MathUtils.smoothstep(distance, 0, 0.46))
      : 0;
  return { lift, widthScale };
}

function bandGeometry(state, radius, wedding = false) {
  const width = wedding ? 1.7 : state.width;
  const profile = bandProfile(state, width).getPoints(12);
  const sides = profile.length - 1;
  const profileNormals = profile.slice(0, sides).map((point, j) => {
    const before = point
      .clone()
      .sub(profile[(j + sides - 1) % sides])
      .normalize();
    const after = profile[(j + 1) % sides].clone().sub(point).normalize();
    const tangent = before.add(after).normalize();
    return new THREE.Vector2(tangent.y, -tangent.x);
  });
  const vertices = [],
    normals = [],
    indices = [],
    segments = 256;
  const step = (Math.PI * 2) / segments;
  for (let i = 0; i <= segments; i++) {
    const a = (i % segments) * step;
    const { lift, widthScale } = bandSection(state, a, wedding);
    const prev = bandSection(state, a - step, wedding);
    const next = bandSection(state, a + step, wedding);
    const stretch = 1 + lift / (BAND_OUTER - BAND_INNER);
    for (let j = 0; j <= sides; j++) {
      const point = profile[j % sides],
        normal = profileNormals[j % sides];
      const height = Math.max(
        0,
        (point.x - BAND_INNER) / (BAND_OUTER - BAND_INNER),
      );
      const r = radius + point.x + height * lift;
      vertices.push(
        Math.sin(a) * r,
        Math.cos(a) * r - 0.25,
        point.y * widthScale,
      );
      // The taper tilts the normal along the arc as well as across the dome.
      const radial = normal.x / (height > 0 ? stretch : 1);
      const axial = normal.y / widthScale;
      const slope =
        -(
          radial * height * (next.lift - prev.lift) +
          axial * point.y * (next.widthScale - prev.widthScale)
        ) /
        (2 * step * r);
      const length = Math.hypot(radial, axial, slope);
      normals.push(
        (Math.sin(a) * radial + Math.cos(a) * slope) / length,
        (Math.cos(a) * radial - Math.sin(a) * slope) / length,
        axial / length,
      );
      if (i < segments && j < sides) {
        const n = i * (sides + 1) + j,
          m = n + sides + 1;
        // Outward winding: the near surface must hide the far side of the band.
        indices.push(n, n + 1, m, m, n + 1, m + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  geometry.setIndex(indices);
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

// Match the shoulder's shading to the shank where the two cast surfaces
// meet. Sample the same D or square profile used by the band mesh.
function polishShoulder(geometry, state, radius) {
  const profile = bandProfile(state).getPoints(12);
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const n = new THREE.Vector3(),
    bandNormal = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      y = positions.getY(i) + 0.25,
      z = positions.getZ(i);
    const r = Math.hypot(x, y);
    if (r > radius + BAND_OUTER + 0.1) continue;
    const { lift, widthScale } = bandSection(state, Math.atan2(x, y));
    const depth = Math.abs(z) / widthScale;
    const j = profile.findIndex((p) => p.y >= depth);
    if (j < 0) continue;
    const a = profile[Math.max(0, j - 1)],
      b = profile[Math.max(1, j)];
    const t = (depth - a.y) / (b.y - a.y);
    const surface = radius + THREE.MathUtils.lerp(a.x, b.x, t) + lift;
    const blend = 1 - THREE.MathUtils.smoothstep(r - surface, 0, 0.085);
    const slope = (a.x - b.x) / ((b.y - a.y) * widthScale);
    bandNormal.set(x / r, y / r, Math.sign(z) * slope).normalize();
    n.fromBufferAttribute(normals, i);
    if (n.dot(bandNormal) <= 0) continue;
    n.lerp(bandNormal, blend).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
}

export function buildRing(s) {
  if (s.stoneCount === 3 && s.basket === "None") s = { ...s, basket: "Basket" };
  const openSolitaire = s.stoneCount === 1 && s.basket === "None";
  const single = s.stoneCount === 1;
  const claw = s.prongTips === "Claw" || s.prongTips === "Petite Claw";
  const ring = new THREE.Group(),
    cuts = new Map(),
    capGeometries = new Map();
  const bandFinish = s.metal === "Mixed" ? s.bandMetal : s.metal;
  const headFinish = s.metal === "Mixed" ? s.headMetal : s.metal;
  const bandColor = polishedMetalColors[bandFinish];
  const headColor = polishedMetalColors[headFinish];
  const bandMetal = createMetalMaterial(bandColor, bandFinish),
    headMetal =
      s.metal === "Mixed"
        ? createMetalMaterial(headColor, headFinish)
        : bandMetal;
  const radius = ringRadius(s.size, s.fit);
  const bandTop = radius - 0.25 + BAND_OUTER;
  const mesh = (geometry, mat = headMetal, parent = ring) => {
    const item = new THREE.Mesh(geometry, mat);
    parent.add(item);
    return item;
  };
  const roundCap = (point, thickness, mat, parent) => {
    if (!capGeometries.has(thickness))
      capGeometries.set(thickness, new THREE.SphereGeometry(thickness, 24, 16));
    const cap = mesh(capGeometries.get(thickness), mat, parent);
    cap.position.copy(point);
  };
  const tube = (
    points,
    thickness,
    mat = headMetal,
    parent = ring,
    closed = false,
  ) => {
    const item = mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(points, closed),
        closed ? 160 : points.length === 2 ? 8 : 48,
        thickness,
        24,
        closed,
      ),
      mat,
      parent,
    );
    if (!closed) {
      roundCap(points[0], thickness, mat, parent);
      roundCap(points.at(-1), thickness, mat, parent);
    }
    return item;
  };
  const gem = (
    shape,
    scale,
    position,
    parent = ring,
    direction,
    { bezel = false } = {},
  ) => {
    const key = `${shape}:${bezel ? "b" : "o"}`;
    if (!cuts.has(key)) {
      const cut = createDiamondCut(shape, headColor, { bezel });
      cut.glints = createDiamondGlints(cut.geometry);
      cuts.set(key, cut);
    }
    const cut = cuts.get(key),
      stone = mesh(cut.geometry, cut.material, parent);
    stone.scale.setScalar(scale);
    stone.position.copy(position);
    stone.userData.isGem = true;
    const sparkle = new THREE.Points(cut.glints.geometry, cut.glints.material);
    sparkle.renderOrder = 2;
    sparkle.userData.isGlint = true;
    sparkle.onBeforeRender = (renderer) => {
      cut.glints.material.uniforms.uViewportHeight.value =
        renderer.domElement.height;
      cut.glints.material.uniformsNeedUpdate = true;
    };
    stone.add(sparkle);
    if (direction)
      stone.quaternion.setFromUnitVectors(up, direction.clone().normalize());
    return stone;
  };
  const specs = settingSpecs(s, bandTop);
  const trilogy =
    specs.length === 3 && s.basket === "Basket" &&
    specs.every((spec) => spec.shape === "Round");
  const railScale = trilogy ? 0.77 : 0.86;
  const railDepth = trilogy ? 0.45 : 0.28;
  const shankMetal = createMetalMaterial(bandColor, bandFinish, specs);
  mesh(bandGeometry(s, radius), shankMetal);
  const shoulderCurves = [];
  const rail = (shape, scale, y, offset, thickness, group) => {
    const points = settingOutline(shape, scale, offset, 128);
    for (const point of points) point.y = y;
    return tube(points, thickness, headMetal, group, true);
  };
  // A claw's rounded point: the taper ends at this fraction of the tip
  // radius, and the round cap at the end uses the same fraction so the
  // nose stays tangent-continuous with the tube's last ring.
  const clawEnd = 0.55;
  const armRadius = (u, body, tip, length) => {
    // Prongs are uniform-gauge rods from the shank root to the girdle,
    // like the reference: full body radius from u = 0, no root flare.
    // Only the very end is shaped — a claw rolls into a blunt, rounded
    // end over the last tip * 7.5 of arc, ending at clawEnd * tip so
    // the cap reads as a soft polished bead rather than a needle, and a
    // Rounded/Tab tip necks to tip in the final 20% so its tip piece
    // sits on a matching neck. Petite Claw therefore only shrinks the
    // tip radius; it never thins the body.
    const remaining = (1 - u) * length;
    if (claw) {
      return body * THREE.MathUtils.lerp(
        (tip * clawEnd) / body,
        1,
        THREE.MathUtils.smoothstep(remaining, 0, tip * 7.5),
      );
    }
    return THREE.MathUtils.lerp(
      body,
      tip,
      THREE.MathUtils.smoothstep(u, 0.8, 1),
    );
  };
  const taperedArm = (curve, bodyRadius, tipRadius, group) => {
    const segments = 96,
      sides = 24;
    const geometry = new THREE.TubeGeometry(curve, segments, bodyRadius, sides);
    const positions = geometry.getAttribute("position");
    const point = new THREE.Vector3();
    for (let i = 0; i <= segments; i++) {
      const center = curve.getPointAt(i / segments);
      const u = i / segments;
      const radiusAt = armRadius(u, bodyRadius, tipRadius, curve.getLength());
      for (let j = 0; j <= sides; j++) {
        const index = i * (sides + 1) + j;
        point
          .fromBufferAttribute(positions, index)
          .sub(center)
          .multiplyScalar(radiusAt / bodyRadius)
          .add(center);
        positions.setXYZ(index, point.x, point.y, point.z);
      }
    }
    geometry.computeVertexNormals();
    const normals = geometry.getAttribute("normal");
    for (let i = 0; i <= segments; i++) {
      const a = i * (sides + 1),
        b = a + sides;
      point
        .fromBufferAttribute(normals, a)
        .add(new THREE.Vector3().fromBufferAttribute(normals, b))
        .normalize();
      normals.setXYZ(a, point.x, point.y, point.z);
      normals.setXYZ(b, point.x, point.y, point.z);
    }
    const arm = mesh(geometry, headMetal, group);
    arm.userData.isProng = true;
    arm.userData.isSolitaireProng = openSolitaire;
    roundCap(
      curve.getPointAt(1),
      tipRadius * (claw ? clawEnd : 1),
      headMetal,
      group,
    );
    // Solitaire roots begin inside the shank and share a single V-shaped
    // foot. Exposed root caps would add a bead at that otherwise smooth join.
    if (!openSolitaire)
      roundCap(curve.getPointAt(0), bodyRadius, headMetal, group);
  };
  const melee = (spec, group, hidden = false) => {
    const tiny = hidden ? 0.054 : single ? 0.09 : 0.061;
    const offset = hidden ? 0 : tiny + 0.012;
    const outlineScale = spec.scale * (hidden ? 0.94 : 1);
    const rough = settingOutline(spec.shape, outlineScale, offset);
    let count = THREE.MathUtils.clamp(
      Math.floor(outlineLength(rough) / (tiny * 2 + 0.014)),
      16,
      64,
    );
    let points = settingOutline(spec.shape, outlineScale, offset, count);
    while (
      count > 8 &&
      points.some(
        (p, i) =>
          p.distanceTo(points[(i + 1) % points.length]) < tiny * 2 + 0.005,
      )
    )
      points = settingOutline(spec.shape, outlineScale, offset, --count);
    // Sit both halo rings down at pavilion level, like the hidden halo,
    // instead of up at the girdle where the channel floats above the head.
    // The larger facing-up stones clear the narrowing pavilion more, not
    // less, as they drop, and the seat and spokes follow this height.
    const y = -spec.depth * 0.34;
    const support = settingOutline(spec.shape, outlineScale, offset);
    for (const p of support) {
      if (hidden) p.setLength(Math.max(0, p.length() - tiny * 0.6));
      p.y = y - (hidden ? 0 : tiny * 0.68);
    }
    mesh(haloSeatGeometry(support, tiny, hidden), headMetal, group);
    if (!hidden) {
      const inside = settingOutline(spec.shape, spec.scale * 0.86, 0, 8);
      const outside = settingOutline(spec.shape, outlineScale, offset, 8);
      for (let i = 0; i < 8; i++) {
        const a = inside[i],
          b = outside[i];
        tube(
          [
            V(a.x, -spec.depth * 0.28, a.z),
            V((a.x + b.x) / 2, y - tiny * 0.65, (a.z + b.z) / 2),
            V(b.x, y - tiny * 0.47, b.z),
          ],
          0.033,
          headMetal,
          group,
        );
      }
    }
    const grainGeometry = hidden
      ? null
      : new THREE.SphereGeometry(0.014, 16, 12);
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      gem(
        "Round",
        tiny,
        V(p.x, y, p.z),
        group,
        hidden ? V(p.x, 0.07, p.z) : undefined,
      );
      if (!hidden) {
        const next = points[(i + 1) % points.length];
        const midpoint = p.clone().add(next).multiplyScalar(0.5);
        const outward = V(next.z - p.z, 0, p.x - next.x).normalize();
        for (const sign of [-1, 1]) {
          const bead = mesh(grainGeometry, headMetal, group);
          bead.scale.y = 1.9;
          bead.position
            .copy(midpoint)
            .addScaledVector(outward, sign * tiny * 0.46);
          bead.position.y = y - 0.012;
        }
      }
    }
  };

  for (const spec of specs) {
    const group = new THREE.Group();
    group.userData.isSetting = true;
    group.position.copy(spec.position);
    group.rotation.z = spec.tilt;
    group.rotation.y = spec.twist ?? 0;
    ring.add(group);
    const centerStone = gem(spec.shape, spec.scale, V(0, 0), group, undefined, {
      bezel: s.basket === "Bezel",
    });
    centerStone.userData.carat = spec.carat;
    centerStone.userData.isCenterStone = true;
    const seat = V(0, -spec.depth - spec.culetClearance - 0.085);
    if (!single) {
      // Project the culet onto the shank and convert back to head space.
      // This also seats raised or mismatched stones without external braces.
      const origin = spec.position.clone().add(V(0, 0.25));
      seat.set(0, -spec.depth, 0)
        .applyQuaternion(group.quaternion)
        .add(origin);
      if (trilogy) seat.x *= 0.86;
      seat.setLength(radius + BAND_OUTER - (trilogy ? 0.052 : 0.025))
        .sub(origin)
        .applyQuaternion(group.quaternion.clone().invert());
    }
    if (!single || s.basket === "Basket") {
      const foot = mesh(basketFootGeometry(spec), headMetal, group);
      foot.position.set(seat.x, seat.y + spec.depth + (single ? 0.04 : 0), 0);
      foot.userData.isMount = true;
    }

    if (s.basket === "Bezel") {
      mesh(bezelGeometry(spec.shape, spec.scale, spec.depth), headMetal, group);
      for (let i = 0; i < 4; i++) {
        const a = prongAngles(spec.shape, "4 Classic", { solitaire: single })[i];
        const [x, z] = diamondOutline(spec.shape, a);
        const base = spec.scale * (single ? 0.04 : 0.2);
        tube(
          [
            V(x * base, 0, z * base).add(seat),
            V(x * spec.scale * 0.59, -spec.depth * 0.6, z * spec.scale * 0.59),
            V(x * spec.scale * 0.99, -spec.depth * 0.25, z * spec.scale * 0.99),
          ],
          single ? 0.081 : 0.054,
          headMetal,
          group,
        );
      }
    } else {
      for (const a of prongAngles(spec.shape, s.prongCount, {
        solitaire: single || trilogy,
      })) {
        const [ox, oz] = diamondOutline(spec.shape, a);
        const x = ox * spec.scale,
          z = oz * spec.scale;
        const petite = s.prongTips === "Petite Claw";
        // Body gauge depends only on the stone/head (via prongScale), never
        // on the tip style. Petite Claw changes only tipRadius below, so
        // its prongs are the same rods with a smaller point.
        const prongScale = THREE.MathUtils.clamp(
          Math.sqrt(spec.scale / 0.53),
          0.65,
          1.3,
        );
        const bodyRadius = (single || trilogy ? 0.082 : 0.065) * prongScale;
        const tipRadius =
          (single || trilogy ? (petite ? 0.031 : 0.048) : petite ? 0.026 : 0.036) *
          prongScale;
        const radial = V(x, 0, z).normalize();
        const curve = prongPath(
          spec,
          centerStone.material.uniforms.uPlanes.value,
          radial,
          seat.y,
          bodyRadius,
          tipRadius,
          single,
          claw,
        );
        if (trilogy) {
          // Converge in one V below the pavilion instead of four splayed
          // posts. The straight shaft from the converged root to the
          // girdle point already forms the V; keep the crown contact
          // untouched.
          curve.points[0].copy(seat).addScaledVector(radial, bodyRadius * 0.35);
        } else curve.points[0].x += seat.x;
        taperedArm(curve, bodyRadius, tipRadius, group);
        const end = curve.getPointAt(1);
        let tip;
        if (s.prongTips === "Tab") {
          // Near-maximum corner radius (clamped to half the smallest
          // dimension) so the tab ends are semicircular and soft.
          tip = mesh(
            new RoundedBoxGeometry(0.068, 0.03, 0.058, 4, 0.014),
            headMetal,
            group,
          );
          tip.rotation.y = -a;
          tip.scale.multiplyScalar(prongScale * (openSolitaire ? 1.15 : 1));
          tip.position.copy(end).addScaledVector(radial, -0.014 * prongScale);
        } else if (s.prongTips === "Rounded") {
          tip = mesh(new THREE.SphereGeometry(0.032, 32, 24), headMetal, group);
          // True sphere (not flattened) so the cap is a round bead.
          tip.scale.setScalar(tipRadius / 0.029);
          tip.position.copy(end).addScaledVector(radial, -0.008 * prongScale);
        }
        if (s.prongPave === "Pavé")
          for (const t of [0.38, 0.57, 0.76]) {
            const point = curve.getPointAt(t);
            const tangent = curve.getTangentAt(t);
            const direction = V(
              radial.x * tangent.y,
              -radial.dot(tangent),
              radial.z * tangent.y,
            );
            const seatOffset =
              armRadius(t, bodyRadius, tipRadius, curve.getLength()) * 0.98;
            point.addScaledVector(direction, seatOffset);
            // Pavé stones sit on the uniform body, so their size follows
            // the body (prongScale via seatOffset), not the tip style.
            gem("Round", 0.027, point, group, direction);
          }
      }
      // Gallery collet: a ring under the pavilion, tucked behind the
      // prongs, plus a small base bearing ring where the prongs meet
      // the shank seat. This app has no Tulip option; the spec's
      // Basket / Cathedral / 4-Prong / 6-Prong cases map onto
      // basket, cathedral, and prongCount. Omit for a plain None
      // basket and for full Bezel sets (handled above).
      const showCollet =
        s.basket !== "None" ||
        s.cathedral === "Cathedral" ||
        s.prongCount === "6 Prong";
      if (showCollet) {
        const colletScale = THREE.MathUtils.clamp(
          Math.sqrt(spec.scale / 0.53),
          0.65,
          1.3,
        );
        const colletBody = (single || trilogy ? 0.082 : 0.065) * colletScale;
        // Elliptical gallery hugging the pavilion at 45% depth: a circular
        // ring sticks out past the narrow sides of elongated stones.
        const gallery = mesh(
          new THREE.TorusGeometry(0.55 * spec.scale, 0.85 * colletBody, 20, 72),
          headMetal,
          group,
        );
        gallery.rotation.x = Math.PI / 2;
        gallery.scale.set(
          spec.halfWidth / spec.scale,
          spec.halfLength / spec.scale,
          1,
        );
        gallery.position.set(0, -spec.depth * 0.45, 0);
        gallery.userData.isCollet = true;
        // Keep the bearing ring inside the shank's tapered top so it does
        // not bulge out of the band's sides under the head.
        const bandHalfTop =
          ((s.width * MM_TO_WORLD) / 2) *
          (s.paveStyle === "Petite French" ? 0.96 : 0.925);
        const bearingTube = 0.55 * colletBody;
        const bearing = mesh(
          new THREE.TorusGeometry(
            Math.max(0.03, Math.min(2.3 * colletBody, 0.9 * bandHalfTop) - bearingTube),
            bearingTube,
            16,
            48,
          ),
          headMetal,
          group,
        );
        bearing.rotation.x = Math.PI / 2;
        bearing.position.copy(seat);
        bearing.userData.isCollet = true;
      }
      if (s.basket !== "None" || s.cathedral === "Cathedral") {
        rail(
          spec.shape,
          spec.scale * railScale,
          -spec.depth * railDepth,
          0,
          trilogy ? 0.068 : 0.039,
          group,
        );
      }
    }
    if (s.basket === "Halo") melee(spec, group);
    if (s.basket === "Hidden halo") melee(spec, group, true);
  }

  if (s.cathedral === "Cathedral") {
    for (const sign of [-1, 1]) {
      const main = specs.reduce(
        (chosen, spec) =>
          sign * spec.position.x > sign * chosen.position.x ? spec : chosen,
        specs[0],
      );
      const attachmentScale = s.basket === "Bezel" ? 0.99 : railScale;
      const attachmentY = -main.depth * railDepth;
      const finish = V(sign * main.halfWidth * attachmentScale, attachmentY, 0)
        .applyAxisAngle(V(0, 0, 1), main.tilt)
        .add(main.position);
      // Wide settings need a longer sweep, beginning lower down the shank.
      const tallArch = single || trilogy;
      const angle = Math.max(
        trilogy ? 1.17 : tallArch ? 0.95 : 0.62,
        Math.atan2(Math.abs(finish.x), finish.y + 0.25) +
          (tallArch ? 0.38 : 0.22),
      );
      const startRadius = radius + BAND_OUTER - (trilogy ? 0.118 : 0.15);
      const start = V(
        sign * startRadius * Math.sin(angle),
        startRadius * Math.cos(angle) - 0.25,
      );
      const lift = Math.max(0.15, finish.y - start.y);
      const shoulder = new THREE.CubicBezierCurve3(
        start,
        start
          .clone()
          .add(
            V(-sign * Math.cos(angle), Math.sin(angle)).multiplyScalar(
              Math.min(0.52, lift * 0.48),
            ),
          ),
        V(
          THREE.MathUtils.lerp(start.x, finish.x, tallArch ? 0.88 : 0.76),
          finish.y - lift * (tallArch ? 0.36 : 0.18),
          finish.z,
        ),
        finish,
      );
      const support = mesh(
        shoulderGeometry(shoulder, (s.width * MM_TO_WORLD) / 2),
        shankMetal,
      );
      polishShoulder(support.geometry, s, radius);
      support.userData.isShoulder = true;
      shoulderCurves.push(shoulder);
    }
  }

  if (s.paveStyle === "Petite French") {
    const placedPave = [];
    const full = s.paveCoverage === "Full band";
    const tiny = Math.min(0.122, s.width * MM_TO_WORLD * 0.42);
    const r = radius + BAND_OUTER + 0.004;
    const count = Math.floor((Math.PI * 2 * r) / (tiny * 2 + 0.014));
    const step = (Math.PI * 2) / count;
    const halfHead = Math.max(
      ...specs.map((spec) => Math.abs(spec.position.x) + spec.halfWidth),
    );
    const clearAngle = Math.max(
      shoulderCurves.length ? 1.03 : 0,
      single && full ? 0.16 : Math.asin(Math.min(0.9, (halfHead + 0.03) / r)),
    );
    const angles = Array.from({ length: count }, (_, i) => i * step - Math.PI);
    const beadGeometry = new THREE.SphereGeometry(0.015, 18, 12);
    const seatCollar = new THREE.TorusGeometry(tiny * 0.96, 0.011, 10, 22);
    seatCollar.rotateX(Math.PI / 2);
    for (const a of angles) {
      if (Math.abs(a) < clearAngle || (!full && Math.abs(a) > 1.85)) continue;
      const radialDir = V(Math.sin(a), Math.cos(a));
      const seatRadius = r + bandSection(s, a).lift;
      const stonePos = V(
        Math.sin(a) * seatRadius,
        Math.cos(a) * seatRadius - 0.25,
      );
      gem("Round", tiny, stonePos, ring, radialDir);
      const collar = mesh(seatCollar, bandMetal);
      collar.position.set(
        Math.sin(a) * (seatRadius - 0.006),
        Math.cos(a) * (seatRadius - 0.006) - 0.25,
        0,
      );
      collar.quaternion.setFromUnitVectors(up, radialDir);
      placedPave.push({ point: stonePos, scale: tiny });
      for (const sign of [-1, 1]) {
        const rootZ = sign * tiny * 1.02;
        const tipZ = sign * tiny * 0.84;
        // Short grains rise from the shank and angle gently inward to clasp
        // the edge of each melee stone.
        const rootR = seatRadius - 0.036;
        const beadR = seatRadius + 0.007;
        tube(
          [
            V(Math.sin(a) * rootR, Math.cos(a) * rootR - 0.25, rootZ),
            V(Math.sin(a) * beadR, Math.cos(a) * beadR - 0.25, tipZ),
          ],
          0.01,
          bandMetal,
        );
        const bead = mesh(beadGeometry, bandMetal);
        bead.position.set(
          Math.sin(a) * beadR,
          Math.cos(a) * beadR - 0.25,
          tipZ,
        );
      }
    }
    // Follow raised shoulders instead of putting the diamonds underneath
    // them on the original circular shank.
    for (const curve of shoulderCurves) {
      const count = Math.max(
        2,
        Math.ceil((curve.getLength() * 0.87) / (tiny * 2 + 0.018)) + 1,
      );
      for (let i = 0; i < count; i++) {
        const u = 0.03 + (i / Math.max(1, count - 1)) * 0.83;
        const point = curve.getPointAt(u);
        const direction = new THREE.Vector3()
          .crossVectors(curve.getTangentAt(u), V(0, 0, 1))
          .normalize();
        if (direction.dot(V(point.x, point.y + 0.25)) < 0) direction.negate();
        const center = point
          .clone()
          .addScaledVector(direction, shoulderThickness(u) + 0.009);
        const radial = V(center.x, center.y + 0.25);
        if (radial.length() < r) {
          direction.copy(radial).normalize();
          center
            .copy(direction)
            .multiplyScalar(r)
            .add(V(0, -0.25, point.z));
        }
        const scale = tiny * THREE.MathUtils.lerp(1, 0.76, u);
        if (
          placedPave.some(
            (existing) =>
              existing.point.distanceTo(center) <
              existing.scale + scale + 0.009,
          )
        )
          continue;
        placedPave.push({ point: center.clone(), scale });
        gem("Round", scale, center, ring, direction);
        for (const sign of [-1, 1]) {
          const grain = mesh(
            new THREE.SphereGeometry(0.013, 16, 12),
            bandMetal,
          );
          grain.position.copy(center).add(V(0, 0, sign * scale * 0.92));
        }
      }
    }
  }
  if (s.surprise === "Add stones")
    for (const sign of [-1, 1])
      gem(
        "Round",
        0.071,
        V(0, bandTop + 0.04, sign * 0.15),
        ring,
        V(0, 0, sign),
      );
  if (s.wedding) {
    const band = mesh(bandGeometry(s, radius, true), bandMetal);
    band.position.z = ((s.width + 1.7) * MM_TO_WORLD) / 2 + 0.018;
  }
  if (s.engraving) {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `72px ${s.engravingStyle === "Cursive" ? '"Segoe Script", "Snell Roundhand", cursive' : "Arial, sans-serif"}`;
    ctx.fillStyle = "rgba(255,246,209,0.65)";
    ctx.fillText(s.engraving, 514, 67, 970);
    ctx.fillStyle = "rgba(65,49,25,0.78)";
    ctx.fillText(s.engraving, 512, 64, 970);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const positions = [],
      uvs = [],
      indices = [],
      count = 64,
      depthSegments = 8,
      stride = depthSegments + 1,
      profile = bandProfile(s).getPoints(12),
      span = Math.min(1.8, 0.12 * s.engraving.length + 0.35);
    // Wrap the lettering onto the inner contour, including the comfort curve,
    // so rounding the band does not hide the engraving beneath the metal.
    const rows = Array.from({ length: stride }, (_, j) => {
      const depth = (j / depthSegments - 0.5) * Math.min(s.width * 0.11, 0.23);
      let inner = Infinity;
      for (let p = 1; p < profile.length; p++) {
        const a = profile[p - 1],
          b = profile[p];
        if (
          Math.abs(b.y - a.y) < 1e-8 ||
          depth < Math.min(a.y, b.y) ||
          depth > Math.max(a.y, b.y)
        )
          continue;
        const t = (depth - a.y) / (b.y - a.y);
        inner = Math.min(inner, a.x + t * (b.x - a.x));
      }
      return { depth, radius: radius + inner - 0.0015 };
    });
    for (let i = 0; i <= count; i++)
      for (let j = 0; j < stride; j++) {
        const a = Math.PI - span / 2 + (i / count) * span,
          { depth, radius: r } = rows[j];
        positions.push(Math.sin(a) * r, Math.cos(a) * r - 0.25, depth);
        uvs.push(1 - i / count, j / depthSegments);
        if (i < count && j < depthSegments) {
          const n = i * stride + j;
          indices.push(n, n + stride, n + 1, n + stride, n + stride + 1, n + 1);
        }
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    mesh(geo, mat);
  }
  return ring;
}

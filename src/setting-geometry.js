import * as THREE from "three";
import { diamondOutline, diamondPlanes } from "./diamond.js";
import { cutProfiles, stoneScale, MM_TO_WORLD } from "./gem-proportions.js";

// Offset the silhouette by a real distance, then space points by arc length.
// Halos stay close to elongated cuts and their melee do not bunch at corners.
export function settingOutline(shape, scale, offset = 0, count = 128) {
  const raw = Array.from({ length: 256 }, (_, i) => {
    const angle = (i / 256) * Math.PI * 2;
    const p = diamondOutline(shape, angle);
    const a = diamondOutline(shape, angle - 0.002);
    const b = diamondOutline(shape, angle + 0.002);
    const normal = new THREE.Vector2(b[1] - a[1], a[0] - b[0]).normalize();
    return new THREE.Vector3(
      p[0] * scale + normal.x * offset,
      0,
      p[1] * scale + normal.y * offset,
    );
  });
  const lengths = [0];
  for (let i = 1; i <= raw.length; i++)
    lengths.push(lengths[i - 1] + raw[i % raw.length].distanceTo(raw[i - 1]));
  let segment = 0;
  return Array.from({ length: count }, (_, i) => {
    const distance = (i / count) * lengths.at(-1);
    while (lengths[segment + 1] < distance) segment++;
    return raw[segment]
      .clone()
      .lerp(
        raw[(segment + 1) % raw.length],
        (distance - lengths[segment]) /
          (lengths[segment + 1] - lengths[segment]),
      );
  });
}

export function outlineLength(points) {
  return points.reduce(
    (sum, p, i) => sum + p.distanceTo(points[(i + 1) % points.length]),
    0,
  );
}

// The largest x-extent of a head's prongs (prong centre plus tube radius)
// when the head is tilted by `tilt` about Z, measured from the head origin.
// Uses the same prong parameters ring-model passes for trilogy heads.
// rootY is taken shallower than any real seat projection can produce
// (the centre head's seat is 0.198 above the culet-clearance level), so
// the slope, and therefore the girdle reach, is never underestimated.
function headReach(spec, tilt, state) {
  const petite = state.prongTips === "Petite Claw";
  const claw = state.prongTips === "Claw" || petite;
  const prongScale = THREE.MathUtils.clamp(
    Math.sqrt(spec.scale / 0.53),
    0.65,
    1.3,
  );
  const body = 0.082 * prongScale;
  const tip = (petite ? 0.031 : 0.048) * prongScale;
  const rootY = 0.25 - spec.depth - spec.culetClearance;
  let reach =
    spec.halfWidth * Math.cos(tilt) + spec.halfLength * Math.sin(Math.abs(tilt));
  const planes = diamondPlanes(spec.shape);
  for (const angle of prongAngles(spec.shape, state.prongCount, {
    solitaire: true,
  })) {
    const [ox, oz] = diamondOutline(spec.shape, angle);
    const radial = new THREE.Vector3(ox * spec.scale, 0, oz * spec.scale).normalize();
    const curve = prongPath(spec, planes, radial, rootY, body, tip, false, claw);
    for (let i = 0; i <= 32; i++) {
      const p = curve.getPointAt(i / 32);
      reach = Math.max(
        reach,
        Math.abs(p.x) * Math.cos(tilt) +
          Math.abs(p.z) * Math.sin(Math.abs(tilt)) +
          body,
      );
    }
  }
  return reach;
}

export function settingSpecs(state, bandTop) {
  // Allow the single head's arms to meet below the culet, including when
  // they carry a gallery. Keep side stones close to the curved shank.
  const culetClearance =
    state.stoneCount === 1 ? 0.16 : 0.045;
  const bandSurface = (x) =>
    Math.max(
      bandTop - 0.32,
      Math.sqrt(Math.max(0, (bandTop + 0.25) ** 2 - x ** 2)) - 0.25,
    );
  const make = (shape, carat, x = 0, z = 0, tilt = 0) => {
    const profile = cutProfiles[shape];
    const scale = stoneScale(shape, carat);
    const depth = (profile.step ? 0.83 : 0.9) * profile.depth * scale;
    const crown = (profile.step ? 0.28 : 0.32) * profile.depth * scale;
    const halfWidth = scale * profile.halfWidth;
    // Seat the pavilion over the local curve of the shank. Using the top of
    // the entire band for every stone creates the tall, disconnected posts.
    const culetX = x + depth * Math.sin(tilt);
    const y = bandSurface(culetX) + depth * Math.cos(tilt) + culetClearance;
    return {
      shape,
      carat,
      scale,
      depth,
      crown,
      culetClearance,
      halfWidth,
      halfLength: scale * profile.halfLength,
      tilt,
      twist: 0,
      position: new THREE.Vector3(x, y, z),
    };
  };
  const center = make(state.shape, state.carat);
  if (state.stoneCount === 1) return [center];
  const second = make(state.secondShape, state.secondCarat);
  const rim =
    state.basket === "Halo"
      ? 0.144
      : state.basket === "Bezel"
        ? 0.168
        : 0.015;
  const clearance = rim * 2 + 0.025;
  if (state.stoneCount === 2) {
    // Toi et Moi: lean each table outward, away from the other stone —
    // left stone +12 deg, right stone -12 deg about Z.
    const toiTilt = THREE.MathUtils.degToRad(12);
    // Keep at least 0.35 mm between the closest girdle edges.
    let pairGap = Math.max(clearance, 0.35 * MM_TO_WORLD);
    // The visible halo ring sits at 34% of the pavilion depth, so leaning
    // each head swings its halo inward by sin(tilt) * 0.34 * depth,
    // partially offset by the cos(tilt) shortening of the ring's width.
    // Widen the pair by the net inward swing of both rings so the halos
    // keep their designed clearance instead of colliding.
    if (state.basket === "Halo") {
      pairGap += Math.max(
        0,
        Math.sin(toiTilt) * 0.34 * (center.depth + second.depth) -
          (1 - Math.cos(toiTilt)) * (center.halfWidth + second.halfWidth) +
          0.01,
      );
    }
    const halfGap = pairGap / 2;
    const pair = [
      make(state.shape, state.carat, -second.halfWidth - halfGap, 0, toiTilt),
      make(state.secondShape, state.secondCarat, center.halfWidth + halfGap, 0, -toiTilt),
    ];
    // Equalize girdle-center height for both stones; raising the lower
    // stone preserves its culet clearance. The small lift keeps the
    // tilted pavilions clear of the curved shank.
    const girdleY = Math.max(...pair.map((spec) => spec.position.y)) + 0.01;
    for (const spec of pair) {
      spec.position.y = girdleY;
      // Bypass twist only if the stones are offset along Z.
      if (spec.position.z !== 0) {
        spec.twist = Math.sign(spec.tilt) * THREE.MathUtils.degToRad(6);
      }
    }
    return pair;
  }
  const third = make(state.thirdShape, state.thirdCarat);
  const roundTrio =
    state.basket === "Basket" &&
    [center, second, third].every((spec) => spec.shape === "Round");
  // A tall center V clears the inner tips of the two sloping baskets.
  if (roundTrio) center.position.y += 0.18;
  const sideTilt = roundTrio ? 0.52 : 0.32;
  const sideGap = roundTrio ? 0.005 : clearance;
  // Space by actual prong reach, not stone extents: prongs reach past the
  // girdle (perpendicular crown clearance), so stone-only spacing lets
  // neighbouring heads' prongs collide on elongated cuts.
  const trilogy = [
    center,
    make(
      state.secondShape,
      state.secondCarat,
      -(headReach(center, 0, state) + headReach(second, sideTilt, state) + sideGap),
      0,
      sideTilt,
    ),
    make(
      state.thirdShape,
      state.thirdCarat,
      headReach(center, 0, state) + headReach(third, sideTilt, state) + sideGap,
      0,
      -sideTilt,
    ),
  ];
  // Bring the side girdles up toward the center pavilion.
  if (state.basket === "Basket") {
    for (const side of trilogy.slice(1)) {
      const rise = THREE.MathUtils.clamp(
        center.position.y -
          center.depth * (roundTrio ? 0.74 : 0.36) -
          side.position.y,
        0,
        side.depth * (roundTrio ? 0.85 : 0.55),
      );
      side.position.y += rise;
    }
  }
  return trilogy;
}

export function prongAngles(shape, style, { solitaire = false } = {}) {
  if (style === "6 Prong")
    return Array.from({ length: 6 }, (_, i) => Math.PI / 2 + (i * Math.PI) / 3);
  if (style === "4 Compass" || shape === "Marquise")
    return [0, Math.PI / 2, Math.PI, Math.PI * 1.5];
  if (shape === "Pear")
    return [Math.PI / 2, Math.PI * 1.12, Math.PI * 1.5, Math.PI * 1.88];
  const p = cutProfiles[shape];
  const corner = Math.atan2(p.halfLength, p.halfWidth);
  return [corner, Math.PI - corner, Math.PI + corner, Math.PI * 2 - corner];
}

// A closed, rounded metal wall replaces the disconnected bezel wires.
// The wall is a solid cast rim ≈0.95 mm wide (0.155 world beyond the
// girdle), rolled over the lower crown facets and tapering down the
// upper 38% of the pavilion.
export function bezelGeometry(shape, scale, depth) {
  const path = settingOutline(shape, scale, 0, 160);
  const bottom = -depth * 0.38,
    top = scale * 0.075;
  const inner = -0.004,
    outer = 0.155,
    r = Math.min(0.02, (top - bottom) * 0.22);
  const profile = new THREE.Shape();
  profile.moveTo(outer, (top + bottom) / 2);
  profile.quadraticCurveTo(outer + 0.012, top - r * 2, outer, top - r);
  profile.quadraticCurveTo(outer, top, outer - r, top);
  profile.lineTo(inner + r, top);
  profile.quadraticCurveTo(inner, top, inner, top - r);
  profile.lineTo(inner, bottom + r);
  profile.quadraticCurveTo(inner, bottom, inner + r, bottom);
  // Tapered underside: the wall narrows inward as it descends, so the
  // pavilion stays open while the rim reads as a solid cast collar.
  profile.lineTo(outer * 0.3, bottom);
  profile.quadraticCurveTo(outer * 0.36, bottom, outer * 0.38, bottom + r);
  profile.quadraticCurveTo(
    outer * 0.62,
    bottom + (top - bottom) * 0.3,
    outer,
    (top + bottom) / 2,
  );
  return galleryGeometry(path, profile);
}

// A rounded channel carries the small halo stones all the way around the
// outline, including between the spokes. Hidden stones face out, not up.
export function haloSeatGeometry(path, size, hidden) {
  const profile = new THREE.Shape();
  const width = size * (hidden ? 0.56 : 0.94);
  const height = size * (hidden ? 0.84 : 0.58);
  profile.absellipse(0, 0, width, height, 0, Math.PI * 2, false);
  return galleryGeometry(path, profile);
}

function galleryGeometry(path, profile) {
  const section = profile.getPoints(6),
    sides = section.length - 1;
  const pn = section.slice(0, sides).map((p, i) => {
    const before = p
      .clone()
      .sub(section[(i + sides - 1) % sides])
      .normalize();
    const after = section[(i + 1) % sides].clone().sub(p).normalize();
    const t = before.add(after).normalize();
    return new THREE.Vector2(t.y, -t.x);
  });
  const vertices = [],
    normals = [],
    indices = [];
  for (let i = 0; i <= path.length; i++) {
    const p = path[i % path.length];
    const t = path[(i + 1) % path.length]
      .clone()
      .sub(path[(i + path.length - 1) % path.length])
      .normalize();
    const outward = new THREE.Vector3(t.z, 0, -t.x);
    for (let j = 0; j <= sides; j++) {
      const q = section[j % sides],
        n = pn[j % sides];
      vertices.push(p.x + outward.x * q.x, p.y + q.y, p.z + outward.z * q.x);
      normals.push(outward.x * n.x, n.y, outward.z * n.x);
      if (i < path.length && j < sides) {
        const a = i * (sides + 1) + j,
          b = a + sides + 1;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

// A hollow, flared base collet / bridge seat joins each set of arms
// directly to the shank, ~2.0 mm wide at the shank contact.
export function basketFootGeometry(spec) {
  const bottom = -0.09;
  const profile = new THREE.Shape();
  profile.moveTo(0.26, 0.031);
  profile.quadraticCurveTo(0.28, 0.057, 0.22, 0.057);
  profile.quadraticCurveTo(0.16, 0.057, 0.13, 0.035);
  profile.lineTo(0.11, bottom + 0.015);
  profile.quadraticCurveTo(0.11, bottom, 0.18, bottom);
  profile.quadraticCurveTo(0.28, bottom, 0.27, bottom + 0.014);
  profile.quadraticCurveTo(0.27, 0.006, 0.26, 0.031);
  return new THREE.LatheGeometry(profile.getPoints(8), 64)
    .scale(spec.halfWidth, 1, spec.halfLength)
    .translate(0, -spec.depth, 0);
}

// Section the actual faceted stone along the prong, not the idealized
// outline. This matters especially at clipped corners and pointed ends.
export function prongPath(spec, planes, radial, rootY, body, tip, open, claw) {
  const section = planes.map((p) => ({
    r: p.x * radial.x + p.z * radial.z,
    y: p.y,
    offset: -p.w * spec.scale,
  }));
  const side = section.filter((p) => p.r > 1e-6);
  const crown = section.filter((p) => p.y > 1e-6);
  const radiusAt = (y) =>
    Math.min(...side.map((p) => (p.offset - p.y * y) / p.r));
  // Perpendicular clearance, not radial: a plane's signed distance from a
  // centreline point is p.r * r + p.y * y - offset, so the tube stays clear
  // when max over planes of that distance reaches the local tube radius.
  // For a tilted pavilion facet (p.r ~ 0.65) only ~0.65 of a radial margin
  // becomes perpendicular clearance, so a fixed radial margin sinks the
  // tube into the facet. clearRadius(y) is the smallest radius whose
  // nearest plane is a full body away, using each plane's own p.r.
  const clearRadius = (y) =>
    Math.min(...side.map((p) => (p.offset - p.y * y + body) / p.r));
  const heightAt = (r) =>
    Math.min(...crown.map((p) => (p.offset - p.r * r) / p.y));
  // Vertical lift above heightAt(r) that puts the point a perpendicular
  // distance `target` from the crown facet binding at that radius: the
  // plane's signed distance from a point at heightAt(r) + lift is
  // p.y * lift, so lift = target / p.y for the binding plane.
  const crownLift = (r, target) => {
    const binding = crown.reduce((a, p) =>
      (p.offset - p.r * r) / p.y < (a.offset - a.r * r) / a.y ? p : a,
    );
    return target / binding.y;
  };
  const rim = radiusAt(0);
  const point = (r, y) => new THREE.Vector3(r * radial.x, y, r * radial.z);
  const rootR = open
    ? body * 0.45
    : 0.2 / Math.hypot(radial.x / spec.halfWidth, radial.z / spec.halfLength);
  // Straight shaft from the shank root to the girdle, rising at one
  // constant angle. The slope is the shallowest one that keeps a full
  // body of perpendicular clearance from every facet plane along the
  // whole run (see clearRadius), so the arm runs parallel to the
  // pavilion instead of hugging it with a mid-shaft belly. The girdle
  // point keeps its previous minimum reach, whichever constraint is
  // tighter. Above shaft(5/6) the arm bends over in a Hermite arc (built
  // below) that leaves along the shaft direction and arrives tangent to
  // the crown run, so the shaft-to-crown turn spreads over the full bend
  // instead of whipping through one short segment at the girdle. The
  // crown run itself is built below with a lift that tracks the tube's
  // taper onto the facet, so the arc rolls onto the crown instead of
  // diving from the shoulder.
  const girdleY = -tip * 0.72;
  let slope = 0;
  for (let i = 1; i <= 48; i++) {
    const y = rootY + ((girdleY - rootY) * i) / 48;
    slope = Math.max(slope, (clearRadius(y) - rootR) / (y - rootY));
  }
  const girdleR = Math.max(rim + body, rootR + slope * (girdleY - rootY));
  const shaft = (fraction) =>
    point(
      rootR + (girdleR - rootR) * fraction,
      rootY + (girdleY - rootY) * fraction,
    );
  const reach = Math.min(rim * 0.23, tip * (claw ? 3.25 : 1.15));
  const contact = rim - reach;
  // The crown run follows the facet from rim+body in to the contact point.
  // The lift above the facet decays smoothly (smoothstep) from body
  // clearance to the final contact lift over the whole run, mirroring the
  // tube's own taper: the centreline converges onto the crown as the local
  // radius shrinks instead of staying a full body high and then diving to
  // the surface in one segment. That single-segment dive made the tip hook
  // sharply downward (tangent flipping from up-inward to down-inward).
  // The first and last points are exactly the previous ones, so the
  // endpoint — and therefore crown contact — is unchanged.
  const crownStart = rim + body;
  const finalLift = tip * (claw ? 0.02 : 0.48);
  const finalTarget = (() => {
    const binding = crown.reduce((a, p) =>
      (p.offset - p.r * contact) / p.y < (a.offset - a.r * contact) / a.y
        ? p
        : a,
    );
    return binding.y * finalLift;
  })();
  const crownPoints = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    const r = crownStart + (contact - crownStart) * t;
    // Track the local tube radius: the lift above the facet follows the
    // radius profile (root -> tip), so the centreline converges onto the
    // crown at the same rate the tube itself tapers. A t-based decay left
    // the lift too high for the still-thick mid-run tube and forced the
    // final segment into a sharp downward hook; radius tracking keeps
    // every segment tangent to the facet.
    const localRadius = THREE.MathUtils.lerp(
      body,
      tip,
      THREE.MathUtils.smoothstep(THREE.MathUtils.clamp(t, 0, 1), 0, 1),
    );
    // Blend the radius-tracked lift down to finalTarget over the last
    // half of the run: the tip must seat on the crown (finalTarget is a
    // perpendicular distance, not a radial margin), and starting the drop
    // at t = 0.5 spreads it over several segments instead of forcing the
    // final segment into a sharp downward hook. The 1.35x radius-tracked
    // headroom absorbs the early pull-down without touching the facet.
    const endBlend = THREE.MathUtils.smoothstep(
      THREE.MathUtils.clamp(t, 0, 1),
      0.5,
      1,
    );
    const target = THREE.MathUtils.lerp(
      localRadius * (claw ? 1.12 : 1.35),
      finalTarget,
      endBlend,
    );
    crownPoints.push(point(r, heightAt(r) + crownLift(r, target)));
  }
  // Girdle bend: a Hermite arc from the girdle point up to the first crown
  // point. It leaves with a vertical tangent (so the arm clears the widest
  // part of the pavilion before turning in) and arrives along the crown
  // run's first segment, so the shaft -> vertical -> crown turn spreads
  // over the full bend height instead of whipping through in one short
  // segment at the top of a vertical stack.
  const bendStart = { r: girdleR, y: girdleY };
  const bendEnd = {
    r: Math.hypot(crownPoints[0].x, crownPoints[0].z),
    y: crownPoints[0].y,
  };
  const endDir = {
    r: Math.hypot(crownPoints[1].x, crownPoints[1].z) - bendEnd.r,
    y: crownPoints[1].y - bendEnd.y,
  };
  const chord = Math.hypot(bendEnd.r - bendStart.r, bendEnd.y - bendStart.y);
  const m0 = { r: 0, y: chord }; // vertical tangent at the bend start
  const m1 = {
    r: (endDir.r / Math.hypot(endDir.r, endDir.y)) * chord,
    y: (endDir.y / Math.hypot(endDir.r, endDir.y)) * chord,
  };
  const bendPoints = [];
  for (let i = 1; i <= 5; i++) {
    const s = i / 6;
    const h00 = 2 * s ** 3 - 3 * s ** 2 + 1;
    const h10 = s ** 3 - 2 * s ** 2 + s;
    const h01 = -2 * s ** 3 + 3 * s ** 2;
    const h11 = s ** 3 - s ** 2;
    bendPoints.push(
      point(
        h00 * bendStart.r + h10 * m0.r + h01 * bendEnd.r + h11 * m1.r,
        h00 * bendStart.y + h10 * m0.y + h01 * bendEnd.y + h11 * m1.y,
      ),
    );
  }
  const points = [
    point(rootR, rootY),
    shaft(1 / 3),
    shaft(2 / 3),
    point(girdleR, girdleY),
    ...bendPoints,
    ...crownPoints,
  ];
  return new THREE.CatmullRomCurve3(points, false, "centripetal");
}

export function shoulderThickness(u) {
  return THREE.MathUtils.lerp(
    0.149,
    0.081,
    THREE.MathUtils.smoothstep(u, 0, 1),
  );
}

export function shoulderGeometry(curve, halfBandWidth) {
  const vertices = [],
    normals = [],
    indices = [],
    segments = 64,
    capSegments = 8,
    sides = 32;
  for (let i = 0; i <= segments + capSegments; i++) {
    const u = Math.min(1, i / segments),
      center = curve.getPointAt(u),
      tangent = curve.getTangentAt(u).normalize();
    // Roll the end into the gallery without an open rim next to the rail.
    const capAngle = (Math.max(0, i - segments) * Math.PI) / (2 * capSegments);
    const endRadius = 0.035;
    center.addScaledVector(tangent, endRadius * Math.sin(capAngle));
    const lateral = new THREE.Vector3(0, 0, 1)
      .addScaledVector(tangent, -tangent.z)
      .normalize();
    const radial = new THREE.Vector3()
      .crossVectors(tangent, lateral)
      .normalize();
    const taper = THREE.MathUtils.smoothstep(u, 0, 1);
    const width = THREE.MathUtils.lerp(
      halfBandWidth * 0.76,
      Math.min(0.09, halfBandWidth * 0.58),
      taper,
    );
    const thickness = shoulderThickness(u);
    for (let j = 0; j <= sides; j++) {
      const a = ((j % sides) / sides) * Math.PI * 2,
        c = Math.cos(a) * Math.cos(capAngle),
        s = Math.sin(a) * Math.cos(capAngle);
      const point = center
        .clone()
        .addScaledVector(radial, c * thickness)
        .addScaledVector(lateral, s * width);
      const normal = radial
        .clone()
        .multiplyScalar(c / thickness)
        .addScaledVector(lateral, s / width)
        .addScaledVector(tangent, Math.sin(capAngle) / endRadius)
        .normalize();
      vertices.push(point.x, point.y, point.z);
      normals.push(normal.x, normal.y, normal.z);
      if (i < segments + capSegments && j < sides) {
        const n = i * (sides + 1) + j,
          m = n + sides + 1;
        indices.push(n, m, n + 1, m, m + 1, n + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

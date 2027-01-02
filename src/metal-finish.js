import * as THREE from "three";

// A fine, continuous metal texture works on the shank, prongs, and galleries
// without UV seams. Pixel-footprint filtering keeps distant grain stable.
const frostNoise = /* glsl */ `
  varying vec3 vFrostPosition;
  float softFrostHash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float softFrostNoise(vec3 p) {
    vec3 cell = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(softFrostHash(cell), softFrostHash(cell + vec3(1,0,0)), f.x),
          mix(softFrostHash(cell + vec3(0,1,0)), softFrostHash(cell + vec3(1,1,0)), f.x), f.y),
      mix(mix(softFrostHash(cell + vec3(0,0,1)), softFrostHash(cell + vec3(1,0,1)), f.x),
          mix(softFrostHash(cell + vec3(0,1,1)), softFrostHash(cell + vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

// The environment map contains the studio, but not the jewelry itself.
// Approximate each head's solid angle on the shank with a soft sphere.
// Using view space keeps the reflected shadows attached during orbiting.
function addSettingReflections(shader, settings, shadowScale = 1) {
  shader.uniforms.uSettings = {
    value: settings.map(
      ({ position, halfWidth, halfLength, depth }) =>
        new THREE.Vector4(
          position.x,
          position.y - depth * 0.22,
          position.z,
          Math.sqrt(halfWidth * halfLength) * 0.76,
        ),
    ),
  };
  // Head positions are constant across the draw. Keep them in uniforms so
  // multi-stone shanks don't exhaust the GPU's varying slots with shadows on.
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
      uniform mat4 modelViewMatrix;
      uniform vec4 uSettings[${settings.length}];`,
    )
    .replace(
      "#include <lights_fragment_maps>",
      /* glsl */ `
      #include <lights_fragment_maps>
      vec3 reflectedRay = reflect(-geometryViewDir, geometryNormal);
      float blocked = 0.0;
      for (int i = 0; i < ${settings.length}; i++) {
        vec3 toHead = (modelViewMatrix * vec4(uSettings[i].xyz, 1.0)).xyz + vViewPosition;
        float radius = uSettings[i].w;
        float along = max(dot(toHead, reflectedRay), 0.0);
        float miss = length(toHead - along * reflectedRay) / radius;
        float coverage = smoothstep(0.0, radius, along) * (1.0 - smoothstep(0.62, 1.18, miss));
        float facing = max(0.0, dot(geometryNormal, normalize(toHead)));
        float proximity = min(1.0, radius * radius / dot(toHead, toHead));
        blocked = max(blocked, ${Number(shadowScale).toFixed(2)} * (0.70 * coverage + 0.22 * facing * proximity));
      }
      radiance *= 1.0 - blocked;
    `,
    );
}

export function createMetalMaterial(color, finish, settings = []) {
  const yellow = /Yellow/.test(finish);
  const rose = /Rose/.test(finish);
  const platinum = finish === "Platinum";
  // Yellow gold is pulled toward a photographic jewelry body: warmer midtones,
  // gold-tinted highlights, and less cream wash under the 3.50 studio exposure.
  const alloyReflectance = {
    "14k Yellow": [1.0, 0.61, 0.22],
    "18k Yellow": [1.0, 0.545, 0.155],
    "14k Rose": [1.0, 0.54, 0.39],
    "18k Rose": [1.0, 0.6, 0.45],
    "14k White": [0.9, 0.89, 0.86],
    "18k White": [0.88, 0.88, 0.87],
    Platinum: [0.8, 0.82, 0.85],
  }[finish];
  const material = new THREE.MeshPhysicalMaterial({
    color: alloyReflectance
      ? new THREE.Color().setRGB(...alloyReflectance)
      : color,
    metalness: 1,
    roughness: yellow ? 0.098 : platinum ? 0.088 : rose ? 0.092 : 0.096,
    envMapIntensity: yellow ? 1.06 : rose ? 1.20 : platinum ? 1.24 : 1.16,
    clearcoat: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vFrostPosition;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvFrostPosition = (modelMatrix * vec4(position, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${frostNoise}`)
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        #include <roughnessmap_fragment>
        vec3 frostCoordinate = vFrostPosition * 240.0;
        float frostFootprint = max(length(dFdx(frostCoordinate)), length(dFdy(frostCoordinate)));
        float frostVisibility = 1.0 - smoothstep(0.55, 1.5, frostFootprint);
        float frostGrain = mix(0.5, softFrostNoise(frostCoordinate), frostVisibility);
        roughnessFactor *= mix(0.90, 1.10, frostGrain);
      `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        #include <normal_fragment_maps>
        float frostHeight = (frostGrain - 0.5) * 0.00004;
        vec3 frostDx = dFdx(-vViewPosition);
        vec3 frostDy = dFdy(-vViewPosition);
        vec3 frostR1 = cross(frostDy, normal);
        vec3 frostR2 = cross(normal, frostDx);
        float frostDet = dot(frostDx, frostR1) * faceDirection;
        if (abs(frostDet) > 1e-12) {
          vec3 frostGradient = sign(frostDet) * (dFdx(frostHeight) * frostR1 + dFdy(frostHeight) * frostR2);
          normal = normalize(abs(frostDet) * normal - frostGradient);
        }
      `,
      );
    if (yellow) {
      const goldHue = /18k/.test(finish)
        ? "vec3(1.0, 0.80, 0.46)"
        : "vec3(1.0, 0.83, 0.52)";
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        /* glsl */ `
        {
          float goldLuma = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
          vec3 goldHue = ${goldHue};
          vec3 goldBody = goldHue * (goldLuma / max(dot(goldHue, vec3(0.2126, 0.7152, 0.0722)), 1e-4));
          float goldPeak = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
          float goldFloor = min(outgoingLight.r, min(outgoingLight.g, outgoingLight.b));
          float goldChroma = goldPeak > 1e-4 ? (goldPeak - goldFloor) / goldPeak : 0.0;
          float wash = 1.0 - smoothstep(0.12, 0.40, goldChroma);
          float highlight = smoothstep(1.15, 2.8, goldLuma);
          outgoingLight = mix(outgoingLight, goldBody, wash * 0.40 + highlight * 0.16);
          // Some camera angles reflect the dark studio flags into the shank.
          // Lift only the darkest yellow-gold faces so they stay gold instead
          // of collapsing to chocolate, without flattening the bright rims.
          goldLuma = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
          float shadow = 1.0 - smoothstep(0.028, 0.11, goldLuma);
          vec3 liftedGold = max(outgoingLight, goldHue * 0.10);
          outgoingLight = mix(outgoingLight, liftedGold, shadow * 0.32);
        }
        #include <opaque_fragment>
      `,
      );
    }
    if (settings.length) addSettingReflections(shader, settings);
  };
  material.customProgramCacheKey = () =>
    `studio-soft-frost-v19-${settings.length}-${yellow ? finish : "plain"}`;
  return material;
}

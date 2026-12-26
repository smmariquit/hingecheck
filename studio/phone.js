import * as THREE from "./three.module.js";

const radians = THREE.MathUtils.degToRad;
const clamp = THREE.MathUtils.clamp;
const { sin, cos, abs } = Math;

function rounded(width, height, corners, bevel, depth) {
  const shape = new THREE.Shape();
  const x = width / 2 - bevel,
    y = height / 2 - bevel;
  const [tl, tr, br, bl] = corners.map((r) => Math.max(0.2, r - bevel));
  shape.moveTo(-x + tl, y);
  shape.lineTo(x - tr, y);
  shape.quadraticCurveTo(x, y, x, y - tr);
  shape.lineTo(x, -y + br);
  shape.quadraticCurveTo(x, -y, x - br, -y);
  shape.lineTo(-x + bl, -y);
  shape.quadraticCurveTo(-x, -y, -x, -y + bl);
  shape.lineTo(-x, y - tl);
  shape.quadraticCurveTo(-x, y, -x + tl, y);
  return new THREE.ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 5,
    curveSegments: 12,
  });
}

function buildCase(root, w, h, horizontal, side, r, materials) {
  const { titanium, lip, black, edge } = materials;
  const width = side && !horizontal ? w / 2 : w;
  const height = side && horizontal ? h / 2 : h;
  const x = side && !horizontal ? (side * width) / 2 : 0;
  const y = horizontal ? (side * height) / 2 : 0;
  const outer =
    side === 0
      ? [1, 1, 1, 1]
      : horizontal
        ? side > 0
          ? [1, 1, 0, 0]
          : [0, 0, 1, 1]
        : side > 0
          ? [0, 1, 1, 0]
          : [1, 0, 0, 1];

  function layer(inset, z, depth, bevel, mat) {
    const trim = side ? (inset + 2) / 2 : 0;
    const geometry = rounded(
      width + 2 * inset - (horizontal ? 0 : trim * 2),
      height + 2 * inset - (horizontal ? trim * 2 : 0),
      outer.map((o) => (o ? r + inset : 8)),
      bevel,
      depth,
    );
    const m = new THREE.Mesh(geometry, mat);
    m.position.set(x + (horizontal ? 0 : side * trim), y + (horizontal ? side * trim : 0), z - depth + bevel);
    root.add(m);
  }
  layer(21, -8, 35, 6, titanium);
  layer(20, -6, 4, 1.6, edge);
  layer(18, -3, 5, 2, black);
  layer(14, -1, 3, 1, lip);
  if (side >= 0 && (!horizontal || side === 1)) {
    for (const [pos, length] of [
      [0.26, 98],
      [0.048, 53],
    ]) {
      const key = new THREE.Mesh(rounded(12, length, [6, 6, 6, 6], 2, 13), edge);
      key.position.set(w / 2 + 19, y + height * pos, -30);
      root.add(key);
    }
  }
}

function screenMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      picture: { value: null },
      size: { value: new THREE.Vector2() },
      vertical: { value: true },
      radius: { value: 30 },
      mask: { value: 0 },
      fold: { value: 0 },
      lens: { value: new THREE.Vector2() },
      selection: { value: new THREE.Vector4(-10, -10, 0, 0) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 viewPos;
      void main(){
        vUv = uv;
        vec4 p = modelViewMatrix * vec4(position,1.);
        viewPos = p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform sampler2D picture;
      uniform vec2 size, lens;
      uniform vec4 selection;
      uniform float radius, mask, fold;
      uniform bool vertical;
      varying vec2 vUv;
      varying vec3 viewPos;
      void main(){
        vec2 pixel = vec2(vUv.x,1.-vUv.y) * size;
        vec2 center = pixel-size*.5;
        vec2 corner = abs(center) - size*.5 + radius;
        if(length(max(corner,0.))>radius) discard;
        float dist = abs(vertical?center.x:center.y);
        vec3 col = texture2D(picture,vUv).rgb;
        vec3 n = normalize(cross(dFdx(viewPos),dFdy(viewPos)));
        vec3 v = normalize(-viewPos);
        vec3 reflected = reflect(-v,n);
        float stripe = 1.-smoothstep(.02,.32,abs(reflected.x+reflected.y*.45+.55));
        float stripLight = 1.-smoothstep(.0,.08,abs(reflected.x-reflected.y*.36-1.04));
        float shine = pow(1.-abs(dot(n,v)),3.);
        col *= 1.-fold*.35*exp(-dist/14.);
        col += vec3(.96,.99,1.)*(.045*stripe+.12*shine+.04*stripLight+.03*fold*exp(-dist/5.));
        if(selection.z>0.){
          vec2 d=abs(pixel-selection.xy-selection.zw*.5)-selection.zw*.5;
          if(max(d.x,d.y)<2.) col=mix(col,vec3(.07,.45,1.),max(d.x,d.y)>-2.?.93:.09);
        }
        if(mask>0. && dist<mask*.5)
          col=vec3(.004,.005,.007)+vec3(.035)*smoothstep(8.,10.,dist);
        float camera=length(pixel-lens);
        if(camera<9.) col=vec3(.005,.006,.009)+.045*vec3(.45,.6,.94)*smoothstep(3.,6.,camera)*(1.-smoothstep(6.,8.,camera));
        gl_FragColor = vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  });
}

// Arc length stays constant. The two tangent planes meet the flexible panel at +/- bend.
function foldProfile(angle, bend) {
  const k = angle / bend;
  const half = Math.abs(angle) < 1e-5 ? bend : Math.sin(angle) / k;
  const rise = Math.abs(angle) < 1e-5 ? 0 : (1 - Math.cos(angle)) / k;
  const dx = half - bend * cos(angle),
    dz = rise - bend * sin(angle);
  return {
    dx,
    dz,
    at(t) {
      if (!angle) return [t, 0];
      if (abs(t) < bend) return [sin(k * t) / k, (1 - cos(k * t)) / k];
      return [t * cos(angle) + Math.sign(t) * dx, abs(t) * sin(angle) + dz];
    },
  };
}

export function createPhone(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: false,
  });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 40, 18000);
  const device = new THREE.Group();
  scene.add(device);
  scene.add(new THREE.HemisphereLight(0xf5faff, 0x9ca5b7, 1.3));
  for (const [x, y, z, intensity] of [
    [-3, 4, 2, 2.4],
    [3, 1, -1, 1.6],
    [0.6, -4, 1, 0.8],
  ]) {
    const light = new THREE.DirectionalLight(0xffffff, intensity);
    light.position.set(x, y, z);
    scene.add(light);
  }
  const metal = (color, specular, shininess) => new THREE.MeshPhongMaterial({ color, specular, shininess });
  const materials = {
    titanium: metal(0x585f68, 0xe4ebfc, 36),
    edge: metal(0x9398a1, 0xffffff, 55),
    black: metal(0x0c0e12, 0x606877, 45),
    lip: metal(0x14161a, 0x292e36, 55),
  };
  const glass = screenMaterial();
  const u = glass.uniforms;
  const ray = new THREE.Raycaster();
  let parts = [],
    screen,
    horizontal = false,
    cover = false;
  let w = 0,
    h = 0,
    angle = 116,
    zoom = 1,
    yaw = -22,
    pitch = 18;

  function build(width, height, isHorizontal, isCover) {
    if (w === width && h === height && isHorizontal === horizontal && isCover === cover) return;
    device.traverse((o) => o.geometry?.dispose());
    device.clear();
    w = width;
    h = height;
    horizontal = isHorizontal;
    cover = isCover;
    const r = Math.min(w, h) < 400 ? 32 : 39;
    u.size.value.set(w, h);
    u.vertical.value = !horizontal;
    u.radius.value = r;
    u.lens.value.set(cover || horizontal ? w / 2 : w * 0.75, 22);
    parts = (cover ? [0] : [-1, 1]).map((side) => {
      const group = new THREE.Group();
      buildCase(group, w, h, horizontal, side, r, materials);
      device.add(group);
      return { side, group };
    });
    if (!cover) {
      const joint = new THREE.Mesh(
        new THREE.CylinderGeometry(16, 16, (horizontal ? w : h) + 32, 40),
        materials.titanium,
      );
      if (horizontal) joint.rotation.z = Math.PI / 2;
      joint.position.z = -19;
      device.add(joint);
    }
    const geo = new THREE.PlaneGeometry(w, h, horizontal ? 1 : 192, horizontal ? 192 : 1);
    screen = new THREE.Mesh(geo, glass);
    screen.frustumCulled = false;
    device.add(screen);
  }

  function draw() {
    if (!screen) return;
    const theta = cover ? 0 : radians((180 - angle) / 2);
    const { at, dx, dz } = foldProfile(theta, 20);
    u.fold.value = theta;
    const { position, uv } = screen.geometry.attributes;
    for (let i = 0; i < uv.count; i++) {
      const x = (uv.getX(i) - 0.5) * w,
        y = (uv.getY(i) - 0.5) * h;
      const [t, z] = at(horizontal ? y : x);
      position.setXYZ(i, horizontal ? x : t, horizontal ? t : y, z);
    }
    position.needsUpdate = true;
    screen.geometry.computeBoundingSphere();
    for (const { group, side } of parts) {
      group.rotation.set(horizontal ? theta * side : 0, horizontal ? 0 : -theta * side, 0);
      group.position.set(horizontal ? 0 : side * dx, horizontal ? side * dx : 0, dz - 1);
    }
    // Keep a small tilt in tabletop view so both touch surfaces remain visible.
    const tilt = horizontal ? clamp(pitch - 31, -Math.max(5, angle / 2 - 12), 47) : pitch;
    device.rotation.set(radians(tilt), radians(yaw), 0, "YXZ");
    const axis = horizontal ? h : w;
    const middle = at(axis / 2)[1] / 2;
    device.position.set(0, 0, -middle).applyEuler(device.rotation);
    const distance = (Math.max(h + 58, (w + 60) / camera.aspect) * 0.5) / Math.tan(radians(camera.fov / 2));
    camera.position.set(0, 0, (distance * 1.21) / zoom);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    draw();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  function hit(x, y) {
    if (!screen) return;
    const bounds = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(
        ((x - bounds.left) / bounds.width) * 2 - 1,
        1 - ((y - bounds.top) / bounds.height) * 2,
      ),
      camera,
    );
    const front = ray.intersectObject(device, true)[0];
    if (!front || front.object !== screen) return;
    const point = { x: front.uv.x * w, y: (1 - front.uv.y) * h };
    if (abs(horizontal ? point.y - h / 2 : point.x - w / 2) < u.mask.value / 2) return;
    return point;
  }

  return {
    hit,
    draw,
    setAngle(value) {
      angle = value;
      draw();
    },
    zoom(factor) {
      zoom = clamp(zoom * factor, 0.66, 1.9);
      draw();
    },
    rotate(x, y) {
      yaw = clamp(yaw + x * 0.32, -84, 84);
      pitch = clamp(pitch + y * 0.27, -60, 60);
      draw();
    },
    reset() {
      zoom = 1;
      pitch = 18;
      yaw = -22;
      draw();
    },
    select(rect) {
      u.selection.value.set(rect?.x || 0, rect?.y || 0, rect?.width || 0, rect?.height || 0);
      draw();
    },
    async display(result, preset, mode, value) {
      const img = new Image();
      img.src = result.image;
      await img.decode();
      const texture = new THREE.Texture(img);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      texture.needsUpdate = true;
      u.picture.value?.dispose();
      u.picture.value = texture;
      u.mask.value = mode.endsWith("gap") ? preset.hinge?.maskLength || 0 : 0;
      build(result.width, result.height, preset.hinge?.orientation === "horizontal", !preset.hinge);
      angle = value;
      draw();
    },
  };
}

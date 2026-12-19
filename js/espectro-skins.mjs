// A local-only cosmetic: only the original hull material changes.
const originals = new WeakMap();
const textures = new WeakMap();
const original = material => originals.get(material) || material;
export function resetEspectroSkin(root) {
  const body = root?.getObjectByName('espectro-skin-body');
  if (!body) return;
  body.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(original) : original(mesh.material);
  });
  delete root.userData.espectroSkin;
}
export function applyEspectroSkin(THREE, root, requested, onError = () => {}) {
  if (!root) return;
  const skin = requested === 'lava' ? 'lava' : 'original';
  root.userData.espectroRequested = skin;
  if (skin === 'original') { resetEspectroSkin(root); return; }
  const body = root.getObjectByName('espectro-skin-body');
  if (!body || root.userData.espectroSkin === skin) return;
  let entry = textures.get(THREE);
  if (!entry) {
    entry = {texture: null, ready: false, failed: false, callbacks: []};
    textures.set(THREE, entry);
    entry.texture = new THREE.TextureLoader().load('./assets/skins/espectro-lava.webp?v=1', () => {
      entry.ready = true; for (const fn of entry.callbacks.splice(0)) fn();
    }, undefined, () => {
      entry.failed = true; textures.delete(THREE); for (const fn of entry.callbacks.splice(0)) fn();
    });
    entry.texture.flipY = false;
    entry.texture.colorSpace = THREE.SRGBColorSpace;
  }
  if (!entry.ready) {
    entry.callbacks.push(() => {
      if (root.userData.espectroRequested !== 'lava') return;
      if (entry.failed) onError(); else applyEspectroSkin(THREE, root, 'lava', onError);
    });
    return;
  }
  body.traverse(mesh => {
    if (!mesh.isMesh) return;
    const replace = source => {
      const base = original(source); const painted = base.clone(); originals.set(painted, base);
      painted.map = entry.texture; painted.color?.set(0xffffff);
      if (painted.emissive) { painted.emissive.set(0xff3508); painted.emissiveMap = entry.texture; painted.emissiveIntensity = 0.75; }
      painted.needsUpdate = true; return painted;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(replace) : replace(mesh.material);
  });
  root.userData.espectroSkin = skin;
}

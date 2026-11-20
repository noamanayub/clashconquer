# Blender headless: "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup -P docs/tools/process_textures.py -- <ambientCG 1K-JPG folders> apps/client/public/textures
# Rescales each CC0 photo albedo so its mean colour matches the game's existing palette for that slot
# (keeps material tints and lighting balanced), then writes colour (1024) + OpenGL normal map (512) JPGs.
import bpy, numpy as np, sys, os

src, out = sys.argv[sys.argv.index("--") + 1:][:2]
os.makedirs(out, exist_ok=True)
# slot: (ambientCG id, target mean sRGB 0-255, grayscale?)
SLOTS = {
    "grass": ("Grass004", (98, 116, 60), False),
    "dirt": ("Ground110", (150, 128, 96), False),
    "sand": ("Ground080", (212, 190, 148), False),
    "snow": ("Snow014", (228, 233, 240), False),
    "forest": ("Ground078", (112, 94, 66), False),
    "pavers": ("PavingStones150", (158, 154, 144), False),
    "rock": ("Rock051", (150, 148, 140), False),
    "stone": ("Bricks113A", (160, 154, 144), False),
    "brick": ("Bricks085", (150, 92, 70), False),
    "wood": ("Planks040", (140, 112, 82), False),
    "oak": ("Wood096", (196, 164, 124), False),
    "tiles": ("RoofingTiles014A", (182, 182, 182), True),
    "plaster": ("Plaster007", (225, 214, 190), False),
    "canvas": ("Fabric086", (225, 219, 203), False),
    "bark": ("Bark014", (91, 71, 50), False),
}
scene = bpy.context.scene
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.display_settings.display_device = "sRGB"
scene.render.image_settings.file_format = "JPEG"


def save(px, size, path, quality):
    img = bpy.data.images.new(os.path.basename(path), size, size, alpha=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(px.ravel())
    scene.render.image_settings.quality = quality
    img.save_render(path, scene=scene)
    bpy.data.images.remove(img)


def load(path, size):
    im = bpy.data.images.load(path)
    im.colorspace_settings.name = "sRGB"
    if tuple(im.size) != (size, size):  # stretching keeps a tileable image tileable
        im.scale(size, size)
    px = np.empty(size * size * 4, np.float32)
    im.pixels.foreach_get(px)
    bpy.data.images.remove(im)
    return px.reshape(size, size, 4)


for slot, (aid, target, gray) in SLOTS.items():
    folder = os.path.join(src, aid)
    color = load(os.path.join(folder, f"{aid}_1K-JPG_Color.jpg"), 1024)
    rgb = color[..., :3]
    if gray:
        rgb[:] = (rgb @ np.array([0.299, 0.587, 0.114], np.float32))[..., None]
    mean = rgb.reshape(-1, 3).mean(0)
    rgb *= (np.array(target, np.float32) / 255.0) / np.maximum(mean, 1e-3)
    np.clip(rgb, 0, 1, out=rgb)
    color[..., 3] = 1
    save(color, 1024, os.path.join(out, f"{slot}.jpg"), 84)
    normal = load(os.path.join(folder, f"{aid}_1K-JPG_NormalGL.jpg"), 512)
    normal[..., 3] = 1
    save(normal, 512, os.path.join(out, f"{slot}_n.jpg"), 90)
    print(f"{slot}: mean {np.round(mean * 255).astype(int)} -> {target}")

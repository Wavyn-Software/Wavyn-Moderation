//! The icon of the tray, the only window of the app: its menu opens the app, restarts it, looks for updates and closes.

use crate::i18n::tr;
use std::path::Path;
use std::sync::Arc;

use tray_icon::menu::{IconMenuItem, Menu, MenuId, PredefinedMenuItem};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder, TrayIconEvent};

use crate::app::{App, UPDATE_PAGE_URL};
use crate::winsys::shown_name;

const OPEN: &str = "open";
/// The name of the app at the top: enabled, because Windows draws the icon of a disabled item in grey. It opens the app.
const TITLE: &str = "title";
const RESTART: &str = "restart";
const CHECK: &str = "check";
const UPDATE: &str = "update";
const QUIT: &str = "quit";

/// RGBA of a PNG, or of the image of an .ico (PNG inside, or a 32 bit bitmap).
fn read_rgba(path: &Path) -> Option<(Vec<u8>, u32, u32)> {
    let bytes = std::fs::read(path).ok()?;
    let data: &[u8] = if path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("ico"))
    {
        let size = u32::from_le_bytes(bytes.get(14..18)?.try_into().ok()?) as usize;
        let offset = u32::from_le_bytes(bytes.get(18..22)?.try_into().ok()?) as usize;
        let image = bytes.get(offset..offset + size)?;
        if !image.starts_with(b"\x89PNG") {
            return read_bitmap(image);
        }
        image
    } else {
        &bytes
    };
    let mut decoder = png::Decoder::new(std::io::Cursor::new(data));
    decoder.set_transformations(
        png::Transformations::normalize_to_color8() | png::Transformations::ALPHA,
    );
    let mut reader = decoder.read_info().ok()?;
    let mut buffer = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buffer).ok()?;
    buffer.truncate(info.buffer_size());
    if info.color_type != png::ColorType::Rgba {
        return None;
    }
    Some((buffer, info.width, info.height))
}

/// The 32 bit bitmap of an .ico (BITMAPINFOHEADER, rows from the bottom, BGRA).
fn read_bitmap(image: &[u8]) -> Option<(Vec<u8>, u32, u32)> {
    let header = u32::from_le_bytes(image.get(0..4)?.try_into().ok()?) as usize;
    let width = i32::from_le_bytes(image.get(4..8)?.try_into().ok()?) as u32;
    let height = (i32::from_le_bytes(image.get(8..12)?.try_into().ok()?) / 2) as u32;
    let bits = u16::from_le_bytes(image.get(14..16)?.try_into().ok()?);
    if bits != 32 {
        return None;
    }
    let pixels = image.get(header..header + (width * height * 4) as usize)?;
    let mut rgba = Vec::with_capacity(pixels.len());
    for row in (0..height).rev() {
        for pixel in pixels[(row * width * 4) as usize..((row + 1) * width * 4) as usize].chunks(4)
        {
            rgba.extend([pixel[2], pixel[1], pixel[0], pixel[3]]);
        }
    }
    Some((rgba, width, height))
}

/// Shrinks an image to size × size by averaging the pixels (weighted by their alpha).
fn shrink(rgba: &[u8], width: u32, height: u32, size: u32) -> Vec<u8> {
    let mut out = Vec::with_capacity((size * size * 4) as usize);
    for y in 0..size {
        for x in 0..size {
            let (x0, x1) = (
                x * width / size,
                ((x + 1) * width / size).max(x * width / size + 1),
            );
            let (y0, y1) = (
                y * height / size,
                ((y + 1) * height / size).max(y * height / size + 1),
            );
            let (mut r, mut g, mut b, mut a, mut n) = (0u64, 0u64, 0u64, 0u64, 0u64);
            for sy in y0..y1 {
                for sx in x0..x1 {
                    let i = ((sy * width + sx) * 4) as usize;
                    let alpha = rgba[i + 3] as u64;
                    r += rgba[i] as u64 * alpha;
                    g += rgba[i + 1] as u64 * alpha;
                    b += rgba[i + 2] as u64 * alpha;
                    a += alpha;
                    n += 1;
                }
            }
            match (r.checked_div(a), g.checked_div(a), b.checked_div(a)) {
                (Some(r), Some(g), Some(b)) => {
                    out.extend([r as u8, g as u8, b as u8, (a / n) as u8])
                }
                _ => out.extend([0, 0, 0, 0]),
            }
        }
    }
    out
}

fn icon(path: &Path, size: u32) -> Option<(Vec<u8>, u32)> {
    let (rgba, width, height) = read_rgba(path)?;
    Some((shrink(&rgba, width, height, size), size))
}

/// The colour of the dot of an available update: the blue of Windows.
const UPDATE_DOT: [u8; 3] = [0x00, 0x78, 0xd4];

/// Draws the dot of an available update on an icon (RGBA, `size` x `size`): a circle of half the icon in its bottom right
/// corner, with a transparent ring that separates it from the drawing. Without a second icon: the tray of Windows has no
/// badges.
fn with_update_dot(mut rgba: Vec<u8>, size: u32) -> Vec<u8> {
    let size = size as f32;
    let radius = size / 4.0;
    let cutout = radius + (size * 0.075).max(1.0);
    let center = size - radius;
    // How much of a pixel a circle covers: a soft edge of one pixel
    let cover = |distance: f32, radius: f32| (radius - distance + 0.5).clamp(0.0, 1.0);
    for (index, pixel) in rgba.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let x = (index % size as usize) as f32 + 0.5;
        let y = (index / size as usize) as f32 + 0.5;
        let distance = ((x - center).powi(2) + (y - center).powi(2)).sqrt();
        let dot = cover(distance, radius);
        let below = f32::from(pixel[3]) / 255.0 * (1.0 - cover(distance, cutout));
        let alpha = dot + below * (1.0 - dot);
        for (channel, colour) in pixel[..3].iter_mut().zip(UPDATE_DOT) {
            let value = f32::from(colour) * dot + f32::from(*channel) * below * (1.0 - dot);
            *channel = if alpha > 0.0 {
                (value / alpha).round() as u8
            } else {
                0
            };
        }
        pixel[3] = (alpha * 255.0).round() as u8;
    }
    rgba
}

fn tray_icon(app: &App) -> Option<Icon> {
    let (rgba, size) = icon(&app.paths.icon("Wavyn-Moderation.ico"), 32)?;
    let rgba = if app.available_version().is_some() {
        with_update_dot(rgba, size)
    } else {
        rgba
    };
    Icon::from_rgba(rgba, size, size).ok()
}

fn menu_item(app: &App, id: &str, label: &str, icon_name: &str, enabled: bool) -> IconMenuItem {
    let menu_icon = icon(&app.paths.icon(icon_name), 16)
        .and_then(|(rgba, size)| tray_icon::menu::Icon::from_rgba(rgba, size, size).ok());
    IconMenuItem::with_id(MenuId::new(id), label, enabled, menu_icon, None)
}

fn build_menu(app: &App) -> Menu {
    let menu = Menu::new();
    let _ = menu.append(&menu_item(
        app,
        TITLE,
        &shown_name(app.dev),
        "Wavyn-Moderation.png",
        true,
    ));
    let _ = menu.append(&PredefinedMenuItem::separator());
    if let Some(version) = app.available_version() {
        let _ = menu.append(&menu_item(
            app,
            UPDATE,
            &tr!("desktop.app.updateToV", version = version),
            "rotate-cw-clock.png",
            true,
        ));
        let _ = menu.append(&PredefinedMenuItem::separator());
    }
    let _ = menu.append(&menu_item(
        app,
        OPEN,
        tr!("moderation.desktop.app.openWavynModeration"),
        "external-link.png",
        true,
    ));
    let _ = menu.append(&menu_item(
        app,
        RESTART,
        tr!("desktop.app.restartApplication"),
        "rotate-ccw.png",
        true,
    ));
    let _ = menu.append(&menu_item(
        app,
        CHECK,
        tr!("desktop.app.checkForUpdates"),
        "refresh-cw.png",
        true,
    ));
    let _ = menu.append(&PredefinedMenuItem::separator());
    let _ = menu.append(&menu_item(
        app,
        "version",
        &tr!("desktop.app.version", version = app.version),
        "info.png",
        false,
    ));
    let _ = menu.append(&PredefinedMenuItem::separator());
    let _ = menu.append(&menu_item(
        app,
        QUIT,
        tr!("desktop.app.quit"),
        "x.png",
        true,
    ));
    menu
}

fn tooltip(app: &App) -> String {
    if app.available_version().is_some() {
        tr!("desktop.app.updateAvailable", name = shown_name(app.dev))
    } else {
        shown_name(app.dev)
    }
}

pub fn create(app: &App) -> anyhow::Result<TrayIcon> {
    let mut builder = TrayIconBuilder::new()
        .with_menu(Box::new(build_menu(app)))
        .with_tooltip(tooltip(app));
    if let Some(icon) = tray_icon(app) {
        builder = builder.with_icon(icon);
    }
    let tray = builder.build()?;
    tracing::info!("Bandeja iniciada.");
    Ok(tray)
}

/// The available version changed: the icon, the tooltip and the item to update.
pub fn refresh(tray: &TrayIcon, app: &App) {
    let _ = tray.set_icon(tray_icon(app));
    let _ = tray.set_tooltip(Some(tooltip(app)));
    tray.set_menu(Some(Box::new(build_menu(app))));
}

pub fn on_menu(app: &Arc<App>, id: &MenuId) {
    match id.as_ref() {
        OPEN | TITLE => app.open_window(None),
        UPDATE => app.open_window(Some(UPDATE_PAGE_URL)),
        RESTART => app.menu_restart(),
        CHECK => app.menu_check_updates(),
        QUIT => app.shutdown(),
        _ => {}
    }
}

pub fn on_tray(app: &Arc<App>, event: &TrayIconEvent) {
    if let TrayIconEvent::DoubleClick { .. } = event {
        app.open_window(None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn icons() -> std::path::PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../icons")
    }

    #[test]
    fn the_tray_icons_load() {
        for name in ["Wavyn-Moderation.ico", "Wavyn-Moderation.png", "info.png"] {
            let (rgba, size) = icon(&icons().join(name), 32).unwrap_or_else(|| panic!("{name}"));
            assert_eq!(rgba.len(), (size * size * 4) as usize, "{name}");
        }
    }

    #[test]
    fn the_update_dot_is_drawn_in_the_corner() {
        let (rgba, size) = icon(&icons().join("Wavyn-Moderation.ico"), 32).unwrap();
        let dotted = with_update_dot(rgba.clone(), size);
        let pixel = |x: u32, y: u32| &dotted[((y * size + x) * 4) as usize..][..4];
        // The centre of the dot, its colour
        assert_eq!(pixel(24, 24), [0x00, 0x78, 0xd4, 255]);
        // The ring around it, transparent
        assert_eq!(pixel(14, 24)[3], 0);
        // The rest of the icon, untouched
        assert_eq!(&dotted[..4 * 8], &rgba[..4 * 8]);
        // TRAY_DOT_PREVIEW=<file.png>: the icon with its dot, to look at it
        if let Ok(path) = std::env::var("TRAY_DOT_PREVIEW") {
            let file = std::fs::File::create(path).unwrap();
            let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), size, size);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            encoder
                .write_header()
                .unwrap()
                .write_image_data(&dotted)
                .unwrap();
        }
    }
}

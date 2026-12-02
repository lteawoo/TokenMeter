use tauri::image::Image;

use crate::providers::ProviderScope;

const SIZE: u32 = 36;
const SAMPLES: u32 = 4;

pub(crate) fn tray_icon_for_scope(scope: ProviderScope) -> Image<'static> {
    let mut rgba = vec![0; (SIZE * SIZE * 4) as usize];
    for y in 0..SIZE {
        for x in 0..SIZE {
            let mut covered = 0;
            for sy in 0..SAMPLES {
                for sx in 0..SAMPLES {
                    let point = (
                        x as f32 + (sx as f32 + 0.5) / SAMPLES as f32,
                        y as f32 + (sy as f32 + 0.5) / SAMPLES as f32,
                    );
                    covered += u32::from(contains(scope, point));
                }
            }
            rgba[((y * SIZE + x) * 4 + 3) as usize] = (covered * 255 / (SAMPLES * SAMPLES)) as u8;
        }
    }
    Image::new_owned(rgba, SIZE, SIZE)
}

type Point = (f32, f32);

fn stroke(point: Point, start: Point, end: Point, radius: f32) -> bool {
    let (dx, dy) = (end.0 - start.0, end.1 - start.1);
    let (x, y) = (point.0 - start.0, point.1 - start.1);
    let t = ((x * dx + y * dy) / (dx * dx + dy * dy)).clamp(0.0, 1.0);
    (x - t * dx).hypot(y - t * dy) <= radius
}

fn contains(scope: ProviderScope, point: Point) -> bool {
    let (x, y) = (point.0 - 18.0, point.1 - 18.0);
    match scope {
        ProviderScope::All => {
            let meter_y = y - 4.0;
            let arc = (x.hypot(meter_y) - 11.0).abs() <= 1.7 && meter_y <= 2.0;
            arc || stroke(point, (18.0, 22.0), (23.5, 15.5), 1.6) || x.hypot(meter_y) <= 2.5
        }
        ProviderScope::Codex => {
            let (dx, dy) = (x.abs() - 7.5, y.abs() - 6.0);
            let rounded_box = dx.max(0.0).hypot(dy.max(0.0)) + dx.max(dy).min(0.0) - 4.0;
            rounded_box.abs() <= 1.6
                || stroke(point, (12.0, 14.5), (16.0, 18.0), 1.25)
                || stroke(point, (16.0, 18.0), (12.0, 21.5), 1.25)
                || stroke(point, (19.5, 21.5), (24.0, 21.5), 1.25)
        }
        ProviderScope::Antigravity => {
            let long_axis = 0.866 * x - 0.5 * y;
            let short_axis = 0.5 * x + 0.866 * y;
            let outer = (long_axis / 14.0).powi(2) + (short_axis / 6.2).powi(2);
            let inner = (long_axis / 11.4).powi(2) + (short_axis / 3.6).powi(2);
            let star = (x.abs() / 6.3).sqrt() + (y.abs() / 8.6).sqrt() <= 1.0;
            star || (outer <= 1.0 && inner >= 1.0)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_icons_are_padded_monochrome_and_antialiased() {
        for scope in [
            ProviderScope::All,
            ProviderScope::Codex,
            ProviderScope::Antigravity,
        ] {
            let icon = tray_icon_for_scope(scope);
            assert_eq!((icon.width(), icon.height()), (36, 36));
            assert_eq!(icon.rgba().len(), 36 * 36 * 4);
            let mut has_opaque = false;
            let mut has_antialiasing = false;
            for (index, pixel) in icon.rgba().chunks_exact(4).enumerate() {
                assert_eq!(&pixel[..3], &[0, 0, 0]);
                if pixel[3] > 0 {
                    assert!((3..33).contains(&(index % 36)));
                    assert!((3..33).contains(&(index / 36)));
                    has_opaque |= pixel[3] == 255;
                    has_antialiasing |= pixel[3] < 255;
                }
            }
            assert!(has_opaque && has_antialiasing);
        }
    }

    #[test]
    fn provider_icons_are_distinct() {
        let all = tray_icon_for_scope(ProviderScope::All);
        let codex = tray_icon_for_scope(ProviderScope::Codex);
        let antigravity = tray_icon_for_scope(ProviderScope::Antigravity);
        assert_ne!(all.rgba(), codex.rgba());
        assert_ne!(all.rgba(), antigravity.rgba());
        assert_ne!(codex.rgba(), antigravity.rgba());
    }
}

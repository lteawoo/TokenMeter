use tauri::image::Image;

use crate::providers::{ProviderId, ProviderScope};

const TRAY_ALL_PNG: &[u8] = include_bytes!("../icons/tray-all.png");
const TRAY_CODEX_PNG: &[u8] = include_bytes!("../icons/tray-codex.png");
const TRAY_ANTIGRAVITY_PNG: &[u8] = include_bytes!("../icons/tray-antigravity.png");

#[cfg(target_os = "macos")]
pub(crate) fn tray_png_bytes_for_provider(provider: ProviderId) -> &'static [u8] {
    match provider {
        ProviderId::Codex => TRAY_CODEX_PNG,
        ProviderId::Antigravity => TRAY_ANTIGRAVITY_PNG,
    }
}

pub(crate) fn tray_icon_for_scope(scope: ProviderScope) -> Image<'static> {
    let bytes = match scope {
        ProviderScope::All => TRAY_ALL_PNG,
        ProviderScope::Codex => TRAY_CODEX_PNG,
        ProviderScope::Antigravity => TRAY_ANTIGRAVITY_PNG,
    };
    Image::from_bytes(bytes)
        .expect("embedded tray icon PNG should decode")
        .to_owned()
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

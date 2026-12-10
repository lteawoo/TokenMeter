use std::{cell::RefCell, ptr};

use objc2::{
    define_class, msg_send, rc::Retained, runtime::AnyObject, sel, AnyThread, DefinedClass,
    MainThreadMarker, MainThreadOnly,
};
use objc2_app_kit::{
    NSApplication, NSBitmapFormat, NSBitmapImageRep, NSCalibratedRGBColorSpace, NSColor,
    NSCompositingOperation, NSEvent, NSEventMask, NSEventModifierFlags, NSEventType, NSFont,
    NSFontAttributeName, NSForegroundColorAttributeName, NSGraphicsContext, NSImage, NSMenu,
    NSStatusBarButton, NSStringDrawing,
};
use objc2_foundation::{NSData, NSDictionary, NSObject, NSPoint, NSRect, NSSize, NSString};
use tauri::{tray::TrayIcon, Runtime};

use crate::{providers::TrayStatusSegment, toggle_or_show_main_window_at_tray, tray_icons};

const BAR_HEIGHT_PT: f64 = 18.0;
const ICON_SIZE_PT: f64 = 16.0;
const ICON_TEXT_GAP_PT: f64 = 3.0;
const SEGMENT_GAP_PT: f64 = 9.0;
const RETINA_SCALE: isize = 2;

struct StatusAction {
    menu: Retained<NSMenu>,
    toggle: Box<dyn Fn()>,
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = StatusAction]
    struct TokenMeterStatusAction;

    impl TokenMeterStatusAction {
        #[unsafe(method(activate:))]
        fn activate(&self, _sender: &NSStatusBarButton) {
            let event = NSApplication::sharedApplication(self.mtm()).currentEvent();
            let secondary = event.is_some_and(|event| {
                matches!(event.r#type(), NSEventType::RightMouseUp | NSEventType::RightMouseDown) ||
                    event.modifierFlags().contains(NSEventModifierFlags::Control)
            });
            let action = self.ivars();
            if secondary {
                action.menu.popUpMenuPositioningItem_atLocation_inView(None, NSEvent::mouseLocation(), None);
            } else {
                (action.toggle)();
            }
        }
    }
);

// NSControl's target is weak. This app owns one status item for its lifetime.
thread_local! {
    static TARGET: RefCell<Option<Retained<TokenMeterStatusAction>>> = const { RefCell::new(None) };
}

pub(super) fn install<R: Runtime>(tray: &TrayIcon<R>) -> tauri::Result<()> {
    let handle = tray.clone();
    tray.with_inner_tray_icon(move |inner| {
        let mtm = MainThreadMarker::new().expect("Tauri installs tray actions on the main thread");
        let Some(item) = inner.ns_status_item() else {
            return;
        };
        let Some(button) = item.button(mtm) else {
            return;
        };
        let Some(menu) = item.menu(mtm) else { return };

        let toggle = Box::new(move || {
            if let Ok(Some(rect)) = handle.rect() {
                toggle_or_show_main_window_at_tray(handle.app_handle(), rect.position, rect.size);
            }
        });
        let target = TokenMeterStatusAction::alloc(mtm).set_ivars(StatusAction { menu, toggle });
        let target: Retained<TokenMeterStatusAction> = unsafe { msg_send![super(target), init] };
        // A permanently attached NSMenu claims the system status button's primary action.
        item.setMenu(None);
        unsafe {
            button.setTarget(Some(&target));
            button.setAction(Some(sel!(activate:)));
        }
        button.sendActionOn(NSEventMask::LeftMouseUp | NSEventMask::RightMouseUp);
        TARGET.with(|slot| slot.replace(Some(target)));
    })
}

fn render_multi_provider_image(segments: &[TrayStatusSegment]) -> Option<Retained<NSImage>> {
    if segments.is_empty() {
        return None;
    }

    let font = NSFont::menuBarFontOfSize(0.0);
    let color = NSColor::blackColor();
    let text_attrs = unsafe {
        NSDictionary::from_slices(
            &[NSFontAttributeName, NSForegroundColorAttributeName],
            &[font.as_ref() as &AnyObject, color.as_ref() as &AnyObject],
        )
    };

    let mut prepared = Vec::with_capacity(segments.len());
    let mut total_width = 0.0_f64;

    for (index, segment) in segments.iter().enumerate() {
        if index > 0 {
            total_width += SEGMENT_GAP_PT;
        }
        let png_bytes = tray_icons::tray_png_bytes_for_provider(segment.provider);
        let data = NSData::with_bytes(png_bytes);
        let icon = NSImage::initWithData(NSImage::alloc(), &data)?;
        let label = NSString::from_str(&segment.text);
        let label_size = unsafe { label.sizeWithAttributes(Some(&text_attrs)) };

        total_width += ICON_SIZE_PT + ICON_TEXT_GAP_PT + label_size.width;
        prepared.push((icon, label, label_size));
    }

    let logical_width = total_width.ceil().max(1.0);
    let pixels_wide = (logical_width as isize) * RETINA_SCALE;
    let pixels_high = (BAR_HEIGHT_PT as isize) * RETINA_SCALE;

    let rep = unsafe {
        NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bitmapFormat_bytesPerRow_bitsPerPixel(
            NSBitmapImageRep::alloc(),
            ptr::null_mut(),
            pixels_wide,
            pixels_high,
            8,
            4,
            true,
            false,
            NSCalibratedRGBColorSpace,
            NSBitmapFormat::empty(),
            0,
            0,
        )
    }?;
    rep.setSize(NSSize::new(logical_width, BAR_HEIGHT_PT));

    let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&rep)?;
    let previous_context = NSGraphicsContext::currentContext();
    NSGraphicsContext::setCurrentContext(Some(&context));

    let mut x = 0.0_f64;
    for (index, (icon, label, label_size)) in prepared.iter().enumerate() {
        if index > 0 {
            x += SEGMENT_GAP_PT;
        }
        let icon_y = (BAR_HEIGHT_PT - ICON_SIZE_PT) / 2.0;
        let icon_rect = NSRect::new(NSPoint::new(x, icon_y), NSSize::new(ICON_SIZE_PT, ICON_SIZE_PT));
        icon.drawInRect_fromRect_operation_fraction(
            icon_rect,
            NSRect::ZERO,
            NSCompositingOperation::SourceOver,
            1.0,
        );
        x += ICON_SIZE_PT + ICON_TEXT_GAP_PT;

        let text_y = (BAR_HEIGHT_PT - label_size.height) / 2.0;
        unsafe {
            label.drawAtPoint_withAttributes(NSPoint::new(x, text_y), Some(&text_attrs));
        }
        x += label_size.width;
    }

    context.flushGraphics();
    NSGraphicsContext::setCurrentContext(previous_context.as_deref());

    let image = NSImage::initWithSize(NSImage::alloc(), NSSize::new(logical_width, BAR_HEIGHT_PT));
    image.addRepresentation(&rep);
    image.setTemplate(true);
    Some(image)
}

pub(super) fn set_multi_provider_image<R: Runtime>(
    tray: &TrayIcon<R>,
    segments: &[TrayStatusSegment],
) -> tauri::Result<()> {
    let owned_segments = segments.to_vec();
    tray.with_inner_tray_icon(move |inner| {
        let mtm = MainThreadMarker::new().expect("Tauri updates tray icons on the main thread");
        let Some(item) = inner.ns_status_item() else {
            return;
        };
        let Some(button) = item.button(mtm) else {
            return;
        };
        if let Some(composite) = render_multi_provider_image(&owned_segments) {
            button.setTitle(&NSString::new());
            button.setImage(Some(&composite));
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::providers::ProviderId;

    #[test]
    fn renders_retina_template_composite_for_all_providers() {
        let segments = vec![
            TrayStatusSegment {
                provider: ProviderId::Codex,
                text: "5H 90 W 80".into(),
            },
            TrayStatusSegment {
                provider: ProviderId::Antigravity,
                text: "5H 74 W 93".into(),
            },
        ];
        let image = render_multi_provider_image(&segments).expect("composite image should render");
        assert!(image.isTemplate());
        let size = image.size();
        assert_eq!(size.height, BAR_HEIGHT_PT);
        assert!(size.width > 100.0);
    }
}

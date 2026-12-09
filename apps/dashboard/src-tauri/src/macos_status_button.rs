use std::cell::RefCell;

use objc2::{
    define_class, msg_send, rc::Retained, runtime::AnyObject, sel, AnyThread, DefinedClass,
    MainThreadMarker, MainThreadOnly,
};
use objc2_app_kit::{
    NSApplication, NSAttributedStringAttachmentConveniences, NSEvent, NSEventMask,
    NSEventModifierFlags, NSEventType, NSFont, NSFontAttributeName, NSImage, NSMenu,
    NSStatusBarButton, NSTextAttachment,
};
use objc2_foundation::{
    NSAttributedString, NSData, NSDictionary, NSMutableAttributedString, NSObject, NSPoint, NSRect,
    NSSize, NSString,
};
use tauri::{tray::TrayIcon, Runtime};

use crate::{providers::TrayStatusSegment, toggle_or_show_main_window_at_tray, tray_icons};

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

pub(super) fn set_multi_provider_title<R: Runtime>(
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

        let result = NSMutableAttributedString::new();
        let font = NSFont::menuBarFontOfSize(0.0);
        let text_attrs = unsafe {
            NSDictionary::from_slices(&[NSFontAttributeName], &[font.as_ref() as &AnyObject])
        };

        for (index, segment) in owned_segments.iter().enumerate() {
            if index > 0 {
                let spacer = NSString::from_str("  ");
                let spacer_attr = unsafe {
                    NSAttributedString::initWithString_attributes(
                        NSAttributedString::alloc(),
                        &spacer,
                        Some(&text_attrs),
                    )
                };
                result.appendAttributedString(&spacer_attr);
            }

            let png_bytes = tray_icons::tray_png_bytes_for_provider(segment.provider);
            let data = NSData::with_bytes(png_bytes);
            if let Some(image) = NSImage::initWithData(NSImage::alloc(), &data) {
                image.setSize(NSSize::new(15.0, 15.0));
                image.setTemplate(true);
                let attachment = NSTextAttachment::new();
                attachment.setImage(Some(&image));
                attachment.setBounds(NSRect::new(NSPoint::new(0.0, -3.0), NSSize::new(15.0, 15.0)));
                let icon_attr = NSAttributedString::attributedStringWithAttachment(&attachment);
                result.appendAttributedString(&icon_attr);
            }

            let label = NSString::from_str(&format!(" {}", segment.text));
            let label_attr = unsafe {
                NSAttributedString::initWithString_attributes(
                    NSAttributedString::alloc(),
                    &label,
                    Some(&text_attrs),
                )
            };
            result.appendAttributedString(&label_attr);
        }

        button.setAttributedTitle(&result);
    })
}

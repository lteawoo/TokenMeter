use std::cell::RefCell;

use objc2::{
    define_class, msg_send, rc::Retained, sel, DefinedClass, MainThreadMarker, MainThreadOnly,
};
use objc2_app_kit::{
    NSApplication, NSEvent, NSEventMask, NSEventModifierFlags, NSEventType, NSMenu,
    NSStatusBarButton,
};
use objc2_foundation::NSObject;
use tauri::{tray::TrayIcon, Runtime};

use crate::toggle_or_show_main_window_at_tray;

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

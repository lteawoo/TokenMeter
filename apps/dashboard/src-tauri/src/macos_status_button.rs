use std::{cell::RefCell, ptr};

use objc2::{
    define_class, msg_send, rc::Retained, runtime::AnyObject, sel, AnyThread, DefinedClass,
    MainThreadMarker, MainThreadOnly,
};
use objc2_app_kit::{
    NSApplication, NSBitmapFormat, NSBitmapImageRep, NSCalibratedRGBColorSpace, NSColor,
    NSCompositingOperation, NSEvent, NSEventMask, NSEventModifierFlags, NSEventType, NSFont,
    NSFontAttributeName, NSFontWeightBold, NSFontWeightMedium, NSForegroundColorAttributeName,
    NSGraphicsContext, NSImage, NSMenu, NSStatusBarButton, NSStringDrawing,
};
use objc2_foundation::{NSData, NSDictionary, NSObject, NSPoint, NSRect, NSSize, NSString};
use tauri::{tray::TrayIcon, Runtime};

use crate::{
    providers::{provider_prefix, TrayStatusSegment},
    toggle_or_show_main_window_at_tray, tray_icons,
};

const SINGLE_LINE_BAR_HEIGHT_PT: f64 = 18.0;
const TWO_LINE_BAR_HEIGHT_PT: f64 = 22.0;
const ICON_SIZE_PT: f64 = 16.0;
const ICON_TEXT_GAP_PT: f64 = 3.0;
const PREFIX_GAP_PT: f64 = 4.0;
const COLUMN_GAP_PT: f64 = 7.0;
const SEGMENT_GAP_PT: f64 = 10.0;
const TWO_LINE_TOP_FONT_PT: f64 = 10.5;
const TWO_LINE_BOTTOM_FONT_PT: f64 = 9.0;
const TWO_LINE_GAP_PT: f64 = -3.0;
const RETINA_SCALE: isize = 2;

#[derive(Clone, Copy)]
pub(super) struct TrayRenderOptions {
    pub(super) show_icons: bool,
    pub(super) show_provider_prefixes: bool,
    pub(super) show_reset_time: bool,
}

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

struct PreparedColumn {
    primary: Retained<NSString>,
    primary_size: NSSize,
    secondary: Option<(Retained<NSString>, NSSize)>,
    width: f64,
}

struct PreparedSegment {
    icon: Option<Retained<NSImage>>,
    prefix: Option<(Retained<NSString>, NSSize)>,
    columns: Vec<PreparedColumn>,
}

fn render_status_image(
    segments: &[TrayStatusSegment],
    options: TrayRenderOptions,
) -> Option<Retained<NSImage>> {
    if segments.is_empty() {
        return None;
    }

    let use_two_line = options.show_reset_time
        && segments
            .iter()
            .any(|segment| segment.columns.iter().any(|column| column.secondary.is_some()));
    let bar_height = if use_two_line {
        TWO_LINE_BAR_HEIGHT_PT
    } else {
        SINGLE_LINE_BAR_HEIGHT_PT
    };

    let single_line_font = NSFont::menuBarFontOfSize(0.0);
    let top_font = NSFont::monospacedDigitSystemFontOfSize_weight(
        TWO_LINE_TOP_FONT_PT,
        unsafe { NSFontWeightBold },
    );
    let bottom_font = NSFont::monospacedDigitSystemFontOfSize_weight(
        TWO_LINE_BOTTOM_FONT_PT,
        unsafe { NSFontWeightMedium },
    );
    let color = NSColor::blackColor();
    let secondary_color = color.colorWithAlphaComponent(0.95);
    let prefix_color = color.colorWithAlphaComponent(0.95);

    let single_line_attrs = unsafe {
        NSDictionary::from_slices(
            &[NSFontAttributeName, NSForegroundColorAttributeName],
            &[single_line_font.as_ref() as &AnyObject, color.as_ref() as &AnyObject],
        )
    };
    let top_attrs = unsafe {
        NSDictionary::from_slices(
            &[NSFontAttributeName, NSForegroundColorAttributeName],
            &[top_font.as_ref() as &AnyObject, color.as_ref() as &AnyObject],
        )
    };
    let bottom_attrs = unsafe {
        NSDictionary::from_slices(
            &[NSFontAttributeName, NSForegroundColorAttributeName],
            &[
                bottom_font.as_ref() as &AnyObject,
                secondary_color.as_ref() as &AnyObject,
            ],
        )
    };
    let prefix_attrs = unsafe {
        NSDictionary::from_slices(
            &[NSFontAttributeName, NSForegroundColorAttributeName],
            &[
                top_font.as_ref() as &AnyObject,
                prefix_color.as_ref() as &AnyObject,
            ],
        )
    };

    let mut prepared = Vec::with_capacity(segments.len());
    let mut total_width = 0.0_f64;

    for (index, segment) in segments.iter().enumerate() {
        if index > 0 {
            total_width += SEGMENT_GAP_PT;
        }

        let icon = if options.show_icons {
            let png_bytes = tray_icons::tray_png_bytes_for_provider(segment.provider);
            let data = NSData::with_bytes(png_bytes);
            let icon = NSImage::initWithData(NSImage::alloc(), &data)?;
            total_width += ICON_SIZE_PT + ICON_TEXT_GAP_PT;
            Some(icon)
        } else {
            None
        };

        let prefix = if !options.show_icons && options.show_provider_prefixes {
            let label = NSString::from_str(provider_prefix(segment.provider));
            let size = unsafe { label.sizeWithAttributes(Some(&prefix_attrs)) };
            total_width += size.width + PREFIX_GAP_PT;
            Some((label, size))
        } else {
            None
        };

        let mut columns = Vec::new();
        if !use_two_line {
            let label = NSString::from_str(&segment.text);
            let label_size = unsafe { label.sizeWithAttributes(Some(&single_line_attrs)) };
            total_width += label_size.width;
            columns.push(PreparedColumn {
                primary: label,
                primary_size: label_size,
                secondary: None,
                width: label_size.width,
            });
        } else {
            for (column_index, column) in segment.columns.iter().enumerate() {
                if column_index > 0 {
                    total_width += COLUMN_GAP_PT;
                }
                if let Some(secondary_text) = column.secondary.as_deref() {
                    let primary = NSString::from_str(&column.primary);
                    let primary_size = unsafe { primary.sizeWithAttributes(Some(&top_attrs)) };
                    let secondary = NSString::from_str(secondary_text);
                    let secondary_size =
                        unsafe { secondary.sizeWithAttributes(Some(&bottom_attrs)) };
                    let width = primary_size.width.max(secondary_size.width);
                    total_width += width;
                    columns.push(PreparedColumn {
                        primary,
                        primary_size,
                        secondary: Some((secondary, secondary_size)),
                        width,
                    });
                } else {
                    let primary = NSString::from_str(&column.primary);
                    let primary_size =
                        unsafe { primary.sizeWithAttributes(Some(&single_line_attrs)) };
                    total_width += primary_size.width;
                    columns.push(PreparedColumn {
                        primary,
                        primary_size,
                        secondary: None,
                        width: primary_size.width,
                    });
                }
            }
        }

        prepared.push(PreparedSegment {
            icon,
            prefix,
            columns,
        });
    }

    let logical_width = total_width.ceil().max(1.0);
    let pixels_wide = (logical_width as isize) * RETINA_SCALE;
    let pixels_high = (bar_height as isize) * RETINA_SCALE;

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
    rep.setSize(NSSize::new(logical_width, bar_height));

    let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&rep)?;
    let previous_context = NSGraphicsContext::currentContext();
    NSGraphicsContext::setCurrentContext(Some(&context));

    let mut x = 0.0_f64;
    for (index, segment) in prepared.iter().enumerate() {
        if index > 0 {
            x += SEGMENT_GAP_PT;
        }
        if let Some(icon) = segment.icon.as_ref() {
            let icon_y = (bar_height - ICON_SIZE_PT) / 2.0;
            let icon_rect =
                NSRect::new(NSPoint::new(x, icon_y), NSSize::new(ICON_SIZE_PT, ICON_SIZE_PT));
            icon.drawInRect_fromRect_operation_fraction(
                icon_rect,
                NSRect::ZERO,
                NSCompositingOperation::SourceOver,
                1.0,
            );
            x += ICON_SIZE_PT + ICON_TEXT_GAP_PT;
        }
        if let Some((prefix, prefix_size)) = segment.prefix.as_ref() {
            let prefix_y = (bar_height - prefix_size.height) / 2.0;
            unsafe {
                prefix.drawAtPoint_withAttributes(NSPoint::new(x, prefix_y), Some(&prefix_attrs));
            }
            x += prefix_size.width + PREFIX_GAP_PT;
        }

        for (column_index, column) in segment.columns.iter().enumerate() {
            if column_index > 0 {
                x += COLUMN_GAP_PT;
            }
            if let Some((secondary, secondary_size)) = column.secondary.as_ref() {
                let stack_height =
                    column.primary_size.height + secondary_size.height + TWO_LINE_GAP_PT;
                let bottom_y = ((bar_height - stack_height) / 2.0).max(0.0);
                let top_y = (bottom_y + secondary_size.height + TWO_LINE_GAP_PT)
                    .min((bar_height - column.primary_size.height).max(0.0));
                let primary_x = x + (column.width - column.primary_size.width) / 2.0;
                let secondary_x = x + (column.width - secondary_size.width) / 2.0;
                unsafe {
                    column.primary.drawAtPoint_withAttributes(
                        NSPoint::new(primary_x, top_y),
                        Some(&top_attrs),
                    );
                    secondary.drawAtPoint_withAttributes(
                        NSPoint::new(secondary_x, bottom_y),
                        Some(&bottom_attrs),
                    );
                }
            } else {
                let text_y = (bar_height - column.primary_size.height) / 2.0;
                unsafe {
                    column.primary.drawAtPoint_withAttributes(
                        NSPoint::new(x, text_y),
                        Some(&single_line_attrs),
                    );
                }
            }
            x += column.width;
        }
    }

    context.flushGraphics();
    NSGraphicsContext::setCurrentContext(previous_context.as_deref());

    let image = NSImage::initWithSize(NSImage::alloc(), NSSize::new(logical_width, bar_height));
    image.addRepresentation(&rep);
    image.setTemplate(true);
    Some(image)
}

pub(super) fn set_status_image<R: Runtime>(
    tray: &TrayIcon<R>,
    segments: &[TrayStatusSegment],
    options: TrayRenderOptions,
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
        if let Some(composite) = render_status_image(&owned_segments, options) {
            button.setTitle(&NSString::new());
            button.setImage(Some(&composite));
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::providers::{ProviderId, TrayMetricColumn};

    #[test]
    fn renders_retina_template_composite_for_all_providers() {
        let segments = vec![
            TrayStatusSegment {
                provider: ProviderId::Codex,
                text: "5H 90 W 80".into(),
                columns: vec![
                    TrayMetricColumn {
                        primary: "5H 90".into(),
                        secondary: None,
                    },
                    TrayMetricColumn {
                        primary: "W 80".into(),
                        secondary: None,
                    },
                ],
            },
            TrayStatusSegment {
                provider: ProviderId::Antigravity,
                text: "5H 74 W 93".into(),
                columns: vec![
                    TrayMetricColumn {
                        primary: "5H 74".into(),
                        secondary: None,
                    },
                    TrayMetricColumn {
                        primary: "W 93".into(),
                        secondary: None,
                    },
                ],
            },
        ];
        let image = render_status_image(
            &segments,
            TrayRenderOptions {
                show_icons: true,
                show_provider_prefixes: false,
                show_reset_time: false,
            },
        )
        .expect("composite image should render");
        assert!(image.isTemplate());
        let size = image.size();
        assert_eq!(size.height, SINGLE_LINE_BAR_HEIGHT_PT);
        assert!(size.width > 100.0);
    }

    #[test]
    fn renders_two_line_template_image_with_reset_countdowns() {
        let segments = vec![TrayStatusSegment {
            provider: ProviderId::Codex,
            text: "5H 90 W 80".into(),
            columns: vec![
                TrayMetricColumn {
                    primary: "5H 90".into(),
                    secondary: Some("3h 20m".into()),
                },
                TrayMetricColumn {
                    primary: "W 80".into(),
                    secondary: Some("4d 12h".into()),
                },
            ],
        }];
        let image = render_status_image(
            &segments,
            TrayRenderOptions {
                show_icons: true,
                show_provider_prefixes: false,
                show_reset_time: true,
            },
        )
        .expect("two-line image should render");
        assert!(image.isTemplate());
        let size = image.size();
        assert_eq!(size.height, TWO_LINE_BAR_HEIGHT_PT);
        assert!(size.width > 60.0);

        let text_only = render_status_image(
            &segments,
            TrayRenderOptions {
                show_icons: false,
                show_provider_prefixes: false,
                show_reset_time: true,
            },
        )
        .expect("text-only two-line image should render");
        assert_eq!(text_only.size().height, TWO_LINE_BAR_HEIGHT_PT);
        assert!(text_only.size().width < size.width);
    }
}

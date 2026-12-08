use std::{fs, path::Path};

/// A fixed port on an external hub does not make its child built into the host.
/// Only exclude a device when every USB connection up to the root hub is fixed.
pub(super) fn is_fixed_to_host(usb_device: &Path) -> bool {
    let Ok(device) = fs::canonicalize(usb_device) else {
        return false;
    };
    let mut saw_device = false;
    for ancestor in device.ancestors() {
        if !ancestor.join("idVendor").is_file() {
            continue;
        }
        // USB root hubs have devpath 0 and no upstream port to classify.
        if attribute_is(ancestor, "devpath", "0") {
            return saw_device;
        }
        if !attribute_is(ancestor, "removable", "fixed") {
            return false;
        }
        saw_device = true;
    }
    // Missing topology or attributes cannot establish that a device is built in.
    false
}

fn attribute_is(path: &Path, name: &str, expected: &str) -> bool {
    fs::read_to_string(path.join(name)).is_ok_and(|value| value.trim() == expected)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    struct UsbTree(PathBuf);

    impl UsbTree {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!(
                "norma-usb-removability-{}-{}",
                std::process::id(),
                normfs_time::local_stamp_ns()
            ));
            fs::create_dir_all(&root).unwrap();
            fs::write(root.join("idVendor"), "1d6b").unwrap();
            fs::write(root.join("devpath"), "0\n").unwrap();
            Self(root)
        }

        fn device(&self, relative: &str, removable: &str) -> PathBuf {
            let device = self.0.join(relative);
            fs::create_dir_all(&device).unwrap();
            fs::write(device.join("idVendor"), "2bc5").unwrap();
            fs::write(device.join("removable"), removable).unwrap();
            device
        }
    }

    impl Drop for UsbTree {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn direct_camera_requires_a_known_fixed_port() {
        let tree = UsbTree::new();
        let camera = tree.device("camera", "fixed\n");
        assert!(is_fixed_to_host(&camera));
        for value in ["removable", "unknown"] {
            fs::write(camera.join("removable"), value).unwrap();
            assert!(!is_fixed_to_host(&camera));
        }
        fs::remove_file(camera.join("removable")).unwrap();
        assert!(!is_fixed_to_host(&camera));
    }

    #[test]
    fn fixed_camera_on_unknown_or_removable_hub_is_not_builtin() {
        let tree = UsbTree::new();
        let hub = tree.device("hub", "unknown");
        let camera = tree.device("hub/camera", "fixed");
        // Orbbec RGB: fixed to the compound hub, whose host connection is unknown.
        assert!(!is_fixed_to_host(&camera));
        fs::write(hub.join("removable"), "removable").unwrap();
        assert!(!is_fixed_to_host(&camera));
        fs::write(hub.join("removable"), "fixed").unwrap();
        assert!(is_fixed_to_host(&camera));
    }

    #[test]
    fn nested_fixed_hubs_require_a_fixed_connection_to_the_host() {
        let tree = UsbTree::new();
        let outer = tree.device("outer", "removable");
        tree.device("outer/inner", "fixed");
        let camera = tree.device("outer/inner/camera", "fixed");
        assert!(!is_fixed_to_host(&camera));
        fs::write(outer.join("removable"), "fixed").unwrap();
        assert!(is_fixed_to_host(&camera));
        fs::remove_file(outer.join("removable")).unwrap();
        assert!(!is_fixed_to_host(&camera));
    }

    #[test]
    fn incomplete_topology_does_not_establish_a_builtin_camera() {
        let tree = UsbTree::new();
        let camera = tree.device("camera", "fixed");
        fs::remove_file(tree.0.join("devpath")).unwrap();
        assert!(!is_fixed_to_host(&camera));
        assert!(!is_fixed_to_host(&tree.0.join("absent")));
    }
}

{
  "targets": [
    {
      "target_name": "mesh_napi",
      "win_delay_load_hook": "true",
      "libraries": [
        "<(module_root_dir)/target/<(mesh_target)/release/mesh_napi.lib",
        "ntdll.lib",
        "userenv.lib",
        "ws2_32.lib",
        "dbghelp.lib"
      ],
      "msvs_settings": {
        "VCLinkerTool": {
          "AdditionalOptions": ["/EXPORT:napi_register_module_v1"]
        }
      }
    }
  ]
}

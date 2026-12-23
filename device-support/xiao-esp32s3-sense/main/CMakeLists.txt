if(MOTOR_SIM)                            # idf.py -DMOTOR_SIM=1 build: simulated motors, only for a test
    set(SIM "../test/motors/sim.c")
endif()
idf_component_register(SRCS "main.c" "camera.c" "card.c" "sector_cache.c" "state.c" "sysinfo.c" "mesh.c" "st_messages.c" "st3215.c" "st3215_calibrate.c" "servo_bus.c" ${SIM}
    INCLUDE_DIRS "."
    REQUIRES normfs-lite mesh-lite bootloader_support esp_partition esp_driver_gpio esp_driver_uart esp_driver_spi esp_driver_sdspi esp_driver_tsens sdmmc esp_wifi esp_netif nvs_flash esp_timer fatfs vfs mbedtls)
target_compile_definitions(${COMPONENT_LIB} PRIVATE ST_BUSES=1)
if(MOTOR_SIM)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE MOTOR_SIM=1)
endif()
# The viewer's pages: tools/viewer.py fills viewer/ from the built station-viewer. Without them the board serves only the data.
if(EXISTS "${CMAKE_CURRENT_LIST_DIR}/../viewer")
    fatfs_create_rawflash_image(viewer ../viewer FLASH_IN_PROJECT)
endif()

if(MOTOR_SIM)                            # idf.py -DMOTOR_SIM=1 build: simulated motors, only for a test
    set(SIM "../test/motors/sim.c")
endif()
if(LAMP)                                 # idf.py -DLAMP=1 build: for the NC lamp, hardware/lamp in norma-core
    set(LAMP_SRCS "lamp.c" "lamp_motion.c" "light.c" "light_fx.c" "kinematics.c" "kin_core.c")
endif()
if(S3_CA)                                # only for a test: idf.py -DS3_CA=<folder with s3_ca.pem> build trusts that certificate and no other
    set(S3_CERT "${S3_CA}/s3_ca.pem")
endif()
idf_component_register(SRCS "main.c" "camera.c" "config.c" "config_file.c" "card.c" "sector_cache.c" "state.c" "sysinfo.c" "mesh.c" "cloud.c" "cloud_core.c" "s3.c" "journal.c" "links.c" "st_messages.c" "st3215.c" "st3215_calibrate.c" "servo_bus.c" "wifi.c" "web.c" ${LAMP_SRCS} ${SIM}
    INCLUDE_DIRS "."
    EMBED_TXTFILES ${S3_CERT}
    REQUIRES normfs-lite mesh-lite kinematics bootloader_support esp_partition esp_driver_gpio esp_driver_uart esp_driver_spi esp_driver_sdspi esp_driver_tsens sdmmc esp_wifi esp_netif nvs_flash esp_timer fatfs vfs mbedtls esp_http_server app_update json esp_http_client)
target_compile_definitions(${COMPONENT_LIB} PRIVATE ST_BUSES=1)
if(S3_CA)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE S3_CA=1)
endif()
if(CLOUD_ORIGIN)                         # another cloud, for a test: idf.py -DCLOUD_ORIGIN=http://192.0.2.7:8080 build
    target_compile_definitions(${COMPONENT_LIB} PRIVATE CLOUD_ORIGIN="${CLOUD_ORIGIN}")
endif()
if(MOTOR_SIM)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE MOTOR_SIM=1)
endif()
if(LAMP)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE LAMP=1)
    if(MOTOR_SIM)
        target_compile_definitions(${COMPONENT_LIB} PRIVATE LAMP_NAME="nc-lamp-test")
    endif()
endif()

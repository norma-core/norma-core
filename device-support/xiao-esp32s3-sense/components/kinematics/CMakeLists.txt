# The arm calculation of the real station, unchanged: software/station/shared/kinematics in norma-core. This folder lies in that repository, or a copy is next door.
set(NC "${CMAKE_CURRENT_LIST_DIR}/../../../..")
if(NOT EXISTS "${NC}/software/station/shared/kinematics/include/nc_clear.h")
    set(NC "${CMAKE_CURRENT_LIST_DIR}/../../../vendor/norma-core")
endif()
set(K "${NC}/software/station/shared/kinematics")
idf_component_register(SRCS "${K}/src/nc_math.c" "${K}/src/nc_solver.c" "${K}/src/nc_box.c" "${K}/src/nc_acceptance.c" "${K}/src/nc_collision.c" "${K}/src/nc_motion.c" "${K}/src/nc_clear.c"
    INCLUDE_DIRS "${K}/include" "${CMAKE_CURRENT_BINARY_DIR}")
target_compile_options(${COMPONENT_LIB} PRIVATE -std=c99 -fno-fast-math -ffp-contract=off)        # as in the station's build.rs
idf_build_get_property(python PYTHON)
set(L "${NC}/hardware/lamp/simulation")
add_custom_command(OUTPUT "${CMAKE_CURRENT_BINARY_DIR}/lamp_model.h" COMMAND ${python} "${CMAKE_CURRENT_LIST_DIR}/gen.py" "${L}" "${CMAKE_CURRENT_BINARY_DIR}/lamp_model.h"
    DEPENDS "${CMAKE_CURRENT_LIST_DIR}/gen.py" "${L}/nc_lamp.urdf" "${L}/nc_lamp.collision.json" VERBATIM)
add_custom_target(lamp_model DEPENDS "${CMAKE_CURRENT_BINARY_DIR}/lamp_model.h")
add_dependencies(${COMPONENT_LIB} lamp_model)

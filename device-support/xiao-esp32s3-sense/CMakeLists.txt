cmake_minimum_required(VERSION 3.16)
# normfs-lite comes from git (main/idf_component.yml), or from the folder next door while working on both.
if(EXISTS "${CMAKE_CURRENT_LIST_DIR}/../normfs-lite/CMakeLists.txt")
    set(EXTRA_COMPONENT_DIRS "${CMAKE_CURRENT_LIST_DIR}/../normfs-lite")
endif()
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(station_lite)

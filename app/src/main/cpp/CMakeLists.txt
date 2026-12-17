cmake_minimum_required(VERSION 3.22.1)
project("tiktokrace")
set(CMAKE_CXX_STANDARD 17)

add_library(native-lib SHARED native-lib.cpp)

add_library(nodejs-mobile SHARED IMPORTED)
set_target_properties(nodejs-mobile PROPERTIES
    IMPORTED_LOCATION ${CMAKE_CURRENT_SOURCE_DIR}/../jniLibs/${ANDROID_ABI}/libnode.so
)

target_include_directories(native-lib PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/include/node
)

target_link_libraries(native-lib
    nodejs-mobile
    log
)

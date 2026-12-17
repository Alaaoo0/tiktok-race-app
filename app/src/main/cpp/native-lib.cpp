#include <jni.h>
#include <string>
#include <vector>
#include <unistd.h>
#include <node.h>

extern "C" JNIEXPORT jint JNICALL
Java_com_tiktokrace_app_NodeService_startNode(JNIEnv* env, jobject, jstring projectDir, jstring mainJs) {
    const char* dirChars = env->GetStringUTFChars(projectDir, nullptr);
    const char* jsChars = env->GetStringUTFChars(mainJs, nullptr);
    std::string dirStr(dirChars);
    std::string jsStr(jsChars);
    env->ReleaseStringUTFChars(projectDir, dirChars);
    env->ReleaseStringUTFChars(mainJs, jsChars);

    chdir(dirStr.c_str());

    std::string arg0 = "node";
    std::vector<char*> argv;
    argv.push_back(const_cast<char*>(arg0.c_str()));
    argv.push_back(const_cast<char*>(jsStr.c_str()));
    argv.push_back(nullptr);

    return node::Start(2, argv.data());
}

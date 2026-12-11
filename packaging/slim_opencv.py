"""Build the detector's CPU image-processing bindings from its wheel's OpenCV revision."""
import ast
from pathlib import Path
import shutil
import subprocess
import sys
from zipfile import ZipFile

REVISION = "b4c5ec4042f097e2a5b386b9d413ec7333d0a184"


def build_opencv(cache, tools, notices):
    root = cache / ("opencv-" + REVISION[:7])
    source, build = root / "source", root / "noipp"
    root.mkdir(exist_ok=True)
    if not (source / ".git").exists():
        subprocess.run(["git", "init", "-q", str(source)], check=True)
    head = subprocess.run(["git", "rev-parse", "--verify", "HEAD"], cwd=source,
                          capture_output=True, text=True).stdout.strip()
    if head != REVISION:
        subprocess.run(["git", "fetch", "--depth", "1", "https://github.com/opencv/opencv.git", REVISION],
                       cwd=source, check=True)
        subprocess.run(["git", "checkout", "--detach", REVISION], cwd=source, check=True)

    # Only register functions used by the shipping worker. Unreferenced image
    # codecs, filters and their dispatch tables can then be eliminated by the linker.
    names = {"getBuildInformation"}
    for tool in tools:
        for node in ast.walk(ast.parse(tool.read_bytes())):
            if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == "cv2":
                names.add(node.attr)
    generator = "modules/python/src2/gen2.py"
    upstream = subprocess.check_output(["git", "show", "HEAD:" + generator], cwd=source).decode("utf8")
    marker = "            self.code_ns_reg.write(func.get_tab_entry())"
    if upstream.count(marker) != 1:
        raise RuntimeError("OpenCV's Python registration generator has changed")
    patched = upstream.replace(marker, "            if ns_name == 'cv' and name in " + repr(sorted(names)) + ":\n    " + marker)
    path = source / generator
    if path.read_text(encoding="utf8") != patched:
        path.write_text(patched, encoding="utf8")

    # Use the bundled NumPy ABI. The checked wheel was downloaded by python_payload.
    wheel = next((cache/"wheels").glob("numpy-2.2.6-cp312-cp312-win_amd64.whl"))
    headers = root/"headers"
    if not (headers/"numpy/_core/include/numpy/arrayobject.h").exists():
        with ZipFile(wheel) as archive:
            for entry in archive.namelist():
                if entry.startswith("numpy/_core/include/"):
                    archive.extract(entry, headers)
    subprocess.run(["cmake", "-S", str(source), "-B", str(build), "-G", "Visual Studio 17 2022", "-A", "x64",
                    "-DBUILD_LIST=core,imgproc,python3", "-DBUILD_SHARED_LIBS=OFF", "-DBUILD_TESTS=OFF",
                    "-DBUILD_PERF_TESTS=OFF", "-DBUILD_EXAMPLES=OFF", "-DBUILD_opencv_apps=OFF",
                    "-DWITH_IPP=OFF", "-DWITH_OPENCL=OFF", "-DWITH_ITT=OFF",
                    "-DPYTHON3_EXECUTABLE="+sys.executable,
                    "-DPYTHON3_NUMPY_INCLUDE_DIRS="+str(headers/"numpy/_core/include")], check=True)
    subprocess.run(["cmake","--build",str(build),"--config","Release","--target","opencv_python3",
                    "--parallel","6","--","/p:CL_MPCount=2"], check=True)
    notices.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source/"LICENSE",notices/"OpenCV-LICENSE.txt")
    return build/"lib/python3/Release/cv2.cp312-win_amd64.pyd"

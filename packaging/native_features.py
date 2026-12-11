"""Compile the optional box-feature kernels using the same VS toolchain as the release."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

def compile_features(target):
    target=Path(target).resolve()
    source=Path(__file__).resolve().parents[1]/"native/geometry_features.c"
    vswhere=Path(os.environ["ProgramFiles(x86)"],"Microsoft Visual Studio/Installer/vswhere.exe")
    install=subprocess.check_output([str(vswhere),"-latest","-products","*","-requires",
        "Microsoft.VisualStudio.Component.VC.Tools.x86.x64","-property","installationPath"],text=True).strip()
    env_script=Path(install)/"VC/Auxiliary/Build/vcvars64.bat"
    if not env_script.is_file():
        raise RuntimeError("The MSVC x64 build tools are required for this release")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        root=Path(tmp)
        shutil.copyfile(source,root/source.name)
        (root/"compile.cmd").write_text('@echo off\ncall "'+str(env_script)+'" >nul || exit /b 1\n'
            'cl /nologo /O2 /MT /LD geometry_features.c /link /out:geometry_features.dll\n')
        subprocess.run(["cmd.exe","/d","/c","compile.cmd"],cwd=root,check=True,env={**os.environ,"VSCMD_SKIP_SENDTELEMETRY":"1"})
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(root/"geometry_features.dll",target)

if __name__=="__main__":
    import sys
    compile_features(sys.argv[1])

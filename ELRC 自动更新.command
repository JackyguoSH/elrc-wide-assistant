#!/usr/bin/python3 -I
"""Foreground updater for a standalone, unpacked ELRC installation on macOS."""

import argparse
import ctypes
import hashlib
from http.client import HTTPException
from io import BytesIO
import json
import os
from pathlib import Path
import re
import stat
import sys
import time
from urllib.request import build_opener, HTTPRedirectHandler, Request
from zipfile import ZipFile, BadZipFile, ZIP_STORED, ZIP_DEFLATED
import zlib

REPO = "JackyguoSH/elrc-wide-assistant"
RAW = f"https://raw.githubusercontent.com/{REPO}/main/manifest.json"
ZIP = f"https://codeload.github.com/{REPO}/zip/refs/heads/main"
PREFIX = "elrc-wide-assistant-main/"
DEFAULT = Path(__file__).absolute().parent
MB = 1024 * 1024
# Generated from the distributed ZIP. Never accept filenames from the network.
FILES = ('LUCIDE-LICENSE.txt', 'content.css', 'content.js', 'detail.css', 'detail.js', 'egate-account.js', 'egate.js', 'entry.css', 'entry.js', 'icons/icon-128.png', 'icons/icon-16.png', 'icons/icon-32.png', 'icons/icon-48.png', 'icons/logo.svg', 'manifest.json', 'playback-position.js', 'playback-volume.js', 'popup.css', 'popup.html', 'popup.js', 'subtitle-source.js', 'sync-db.js', 'sync-reader.js', 'sync-worker.js', 'sync.css', 'sync.html', 'sync.js', 'update.js', 'vendor/KATEX-LICENSE.txt', 'vendor/katex-auto-render.min.js', 'vendor/katex.min.js')
INITIAL = 'fd0b43386796372b9b8b9bb2b40216e984b45e43bbd67dc7e3dd28268cf50e1f'
UPDATER = "ELRC 自动更新.command"
IMAGES = {"README-cover.webp", "README-guide.webp"}
PRESERVE = IMAGES | {UPDATER, "README.md", "AGENTS.md", ".DS_Store", "icons/.DS_Store", "vendor/.DS_Store"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique_object(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "JSON 中存在重复字段")
    return obj


def parse(data):
    obj = json.loads(data.decode("utf-8"), object_pairs_hook=unique_object)
    require(isinstance(obj, dict), "返回的 JSON 格式有误")
    return obj


def version(manifest):
    require(manifest.get("name") in ("ShanghaiTech+", "ELRC 宽屏助手") and manifest.get("manifest_version") == 3,
            "扩展名称或清单格式不符")
    value = manifest["version"]
    require(re.fullmatch(r"(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){0,3}", value),
            "版本号格式有误")
    parts = tuple(map(int, value.split(".")))
    require(0 < max(parts) <= 65535, "版本号超出范围")
    return parts + (0,) * (4 - len(parts))


def policy(manifest):
    return {k: v for k, v in manifest.items() if k not in ("description", "version", "version_name")}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError("GitHub 请求发生重定向，已停止")


def fetch(url, limit):
    require(url in (RAW, ZIP), "仓库地址不符")
    request = Request(url, headers={"User-Agent": "ELRC-local-updater", "Cache-Control": "no-cache"})
    with build_opener(NoRedirect).open(request, timeout=20) as response:
        require(response.status == 200 and response.url == url, "GitHub 响应地址或状态有误")
        data = response.read(limit + 1)
    require(len(data) <= limit, "下载内容过大")
    return data


def fingerprint(files):
    hashes = [(name, hashlib.sha256(files[name]).hexdigest()) for name in sorted(FILES)]
    return hashlib.sha256(json.dumps(hashes).encode()).hexdigest()


def read_file(path, limit):
    require(stat.S_ISREG(path.lstat().st_mode), f"不是普通文件 {path}")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as source:
        info = os.fstat(source.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, f"不是独立的普通文件 {path}")
        require(info.st_size <= limit, f"文件过大 {path}")
        data = source.read(limit + 1)
    require(len(data) == info.st_size, f"文件已变动 {path}")
    return data


def check_directory(root):
    require(".." not in root.parts and root.is_absolute() and root != root.parent,
            "目录路径不安全")
    require(not any(p.is_symlink() for p in (root, *root.parents)), "路径含符号链接")
    require(root.is_dir() and root.stat().st_uid == os.getuid(), "请选择自己的扩展目录")


def snapshot(root):
    check_directory(root)
    require(not any(os.path.lexists(p / ".git") for p in root.parents), "扩展位于 Git 工作区内")
    directories = {Path(f).parent.as_posix() for f in FILES}
    files = {}
    remaining = 5 * MB

    def visit(folder):
        nonlocal remaining
        for path in folder.iterdir():
            name = path.relative_to(root).as_posix()
            if stat.S_ISDIR(path.lstat().st_mode):
                require(name in directories, f"存在额外目录 {name}，请保留并手动更新")
                visit(path)
            else:
                require(name in FILES or name in PRESERVE, f"存在额外文件 {name}，请保留并手动更新")
                if name in IMAGES:
                    files[name] = read_file(path, 2 * MB)
                else:
                    files[name] = read_file(path, min(MB, remaining))
                    remaining -= len(files[name])

    visit(root)
    require(set(FILES) <= files.keys(), "扩展文件不完整")
    return files


def backup_dir(root, files):
    # Each successful exchange keeps the previous folder and a receipt for the new one.
    v = parse(files["manifest.json"])["version"]
    return root.with_name(f"{root.name}-备份-更新至{v}-{fingerprint(files)[:12]}")


def verify_local(root, files):
    digest = fingerprint(files)
    if digest == INITIAL:
        return
    directory = backup_dir(root, files)
    message = "无法确认本地文件，可能已修改或缺少上次更新备份。请手动核对版本"
    require(not directory.is_symlink() and directory.is_dir() and
            directory.stat().st_uid == os.getuid() and not directory.stat().st_mode & 0o077, message)
    receipt = directory / "verified.sha256"
    require(receipt.exists() and read_file(receipt, 64) == digest.encode(), message)


def package(data, expected=None):
    """Read just the manifest for discovery, or verify and return the allowlisted files."""
    require(len(data) <= 8 * MB, "压缩包过大")
    with ZipFile(BytesIO(data)) as archive:
        require(re.fullmatch(b"[0-9a-f]{40}", archive.comment), "压缩包缺少 GitHub 提交标识")
        entries = archive.infolist()
        require(len(entries) <= 256 and sum(e.file_size for e in entries) <= 12 * MB, "压缩包内容过大")
        names = set()
        selected = {}
        for item in entries:
            path = item.filename
            key = path.removesuffix("/")
            require(path == item.orig_filename and path.startswith(PREFIX) and "\\" not in path
                    and not {"", ".", ".."}.intersection(key.split("/")), "压缩包路径不安全")
            require(key.casefold() not in names, "压缩包含重复路径")
            names.add(key.casefold())
            kind = stat.S_IFMT(item.external_attr >> 16)
            wanted = stat.S_IFDIR if item.is_dir() else stat.S_IFREG
            require(kind in (0, wanted) and not item.flag_bits & 1
                    and item.compress_type in (ZIP_STORED, ZIP_DEFLATED), "压缩包文件类型不安全")
            if item.is_dir():
                require(item.file_size == 0, "目录项大小有误")
                continue
            name = path[len(PREFIX):]
            if name in FILES:
                require(item.file_size <= MB, "扩展文件过大")
                selected[name] = item
            elif expected is not None:
                require(not name.lower().endswith((".js", ".mjs", ".html", ".css", ".wasm", ".json")),
                        "存在新的扩展文件，请手动核对")

        require("manifest.json" in selected and selected["manifest.json"].file_size <= 65536,
                "压缩包清单缺失或过大")
        manifest = archive.read(selected["manifest.json"])
        remote = parse(manifest)
        version(remote)
        if expected is None:
            return remote
        require(remote == expected, "远端版本或配置在检查期间变化，请稍后重试")
        require(selected.keys() == set(FILES) and sum(e.file_size for e in selected.values()) <= 5 * MB,
                "扩展大小或文件清单有误")
        print(f"正在核对 GitHub 提交 {archive.comment.decode()[:12]}")
        return {name: archive.read(entry) for name, entry in selected.items()}


def swap(a, b):
    # macOS RENAME_SWAP exchanges both directories atomically on one volume.
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.renamex_np(os.fsencode(a), os.fsencode(b), 0x00000002) != 0:
        raise OSError(os.strerror(ctypes.get_errno()))


def install(root, old, updated):
    backup = backup_dir(root, updated)
    backup.mkdir(mode=0o700)  # Exclusive creation also prevents two simultaneous installs.
    stage = backup / root.name
    stage.mkdir(mode=0o700)
    for name, data in updated.items():
        path = stage / name
        path.parent.mkdir(exist_ok=True)
        with path.open("xb") as output:
            output.write(data)
            if name == UPDATER:
                os.fchmod(output.fileno(), (root / name).lstat().st_mode & 0o777)
    require(snapshot(stage) == updated and snapshot(root) == old, "更新期间文件发生变动")
    print(f"交换目录，原版本将保存在 {stage}", flush=True)
    swap(root, stage)
    try:
        require(snapshot(root) == updated and snapshot(stage) == old, "安装后校验失败")
        with (backup / "verified.sha256").open("x") as receipt:
            receipt.write(fingerprint(updated))
    except BaseException:
        swap(root, stage)
        print("已回滚到原版本。")
        raise
    print("文件更新完成。开启自动检查后，扩展会在下次本机检查时重载。也可到 chrome://extensions 手动重新加载，再刷新课程页面。")
    print("请保留本次备份目录，下次更新会用它核对安装记录。")


def check(root, check_only):
    check_directory(root)
    initial = read_file(root / "manifest.json", 65536)
    local = parse(initial)
    here = version(local)
    archive = None
    try:
        preview = parse(fetch(RAW, 65536))
    except (OSError, HTTPException):
        print("无法连接 GitHub 原始文件服务，改从同一仓库的 main 压缩包读取版本。", flush=True)
        archive = fetch(ZIP, 8 * MB)
        preview = package(archive)
    target = version(preview)
    print(f"本地 {local['version']}  ·  GitHub main {preview['version']}")
    if target <= here:
        print("本地已是最新版本。" if target == here else "本地版本更高，保持当前版本。")
        return
    print("发现新版本。")
    require(policy(local) == policy(preview), "权限、匹配范围或其他清单配置有变化，请手动核对")
    if check_only:
        return
    current = snapshot(root)
    require(current["manifest.json"] == initial, "检查期间版本发生变化")
    verify_local(root, current)
    if archive is None:
        archive = fetch(ZIP, 8 * MB)
    updated = package(archive, expected=preview)
    require(not PRESERVE.intersection(updated), "本地保留文件不得参与更新")
    install(root, current, {**current, **updated})


def main():
    parser = argparse.ArgumentParser(description="在前台更新 Mac 上的 ShanghaiTech+ 未打包扩展")
    parser.add_argument("--directory", type=Path, default=DEFAULT, help="指定未打包扩展目录，默认使用本脚本所在目录")
    parser.add_argument("--check", action="store_true", help="只检查一次版本，不写入文件")
    args = parser.parse_args()
    root = args.directory.expanduser().absolute()
    print(f"ShanghaiTech+  ·  https://github.com/{REPO}  ·  main\n本地目录 {root}")
    if not args.check:
        print("前台自动更新已开启。每 6 小时检查一次，发现兼容的新版本后备份并更新文件。")
        print("按 Ctrl+C 或关闭此窗口即可停止。扩展内的开关仅控制扩展自己的版本检查和重载。")
    while True:
        print(time.strftime("%Y-%m-%d %H:%M:%S  正在检查 GitHub main 分支…"), flush=True)
        try:
            check(root, args.check)
        except (OSError, HTTPException, BadZipFile, zlib.error, EOFError, ValueError,
                TypeError, KeyError, RecursionError) as error:
            print("检查或更新未完成。", error, file=sys.stderr)
            if args.check:
                return 1
        if args.check:
            return 0
        time.sleep(6 * 60 * 60)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\n已停止自动更新。")

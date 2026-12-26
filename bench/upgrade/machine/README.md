# The test machine

A Windows of its own for `bench/upgrade/run.mjs`, in a container with hardware virtualisation (`/dev/kvm`, on Windows through WSL 2 and Docker Desktop). It downloads the evaluation version of Windows 11 from Microsoft (about 7 GB) and installs it without questions.

```
mkdir -p target/vm/storage target/vm/shared/user target/vm/shared/admin
docker run -d --name ps-win --device /dev/kvm --device /dev/net/tun --cap-add NET_ADMIN \
  -e VERSION=11e -e RAM_SIZE=8G -e CPU_CORES=6 -e DISK_SIZE=48G -p 127.0.0.1:8006:8006 \
  -v <project>/target/vm/storage:/storage -v <project>/target/vm/shared:/shared \
  -v <project>/bench/upgrade/machine:/oem --stop-timeout 120 dockurr/windows:6.06
```

`install.bat` registers `agent.ps1` twice, once as the signed-in user and once with administrator rights. Each copy runs the scripts that appear in `shared/user` or `shared/admin` and puts the output beside them. The screen is at http://127.0.0.1:8006.

Then, on the computer:

```
node bench/upgrade/build.mjs     # packages of three versions, and one that does not work
node bench/upgrade/run.mjs       # prepare, window, background, mute, power
```

The certificates for the stand-in of GitHub (`target/upgrade/ca.pem`, `packages/server.pem` and `server.key`) are made with `openssl` for `github.com` and `release-assets.githubusercontent.com`. Only the test machine trusts them.

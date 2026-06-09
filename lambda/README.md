# Thumbnail Lambda

S3-triggered function. On every new object under `uploads/`, it writes a 240px
WebP thumbnail to `thumbnails/`. This is the **serverless cloud-computing** part
of the project (the EC2 container handles the interactive edits; this scales
per-upload with no server to run).

## Build the deployment package

```bash
./build.sh          # produces function.zip with Linux sharp binaries (needs Docker)
```

> sharp ships native binaries, so they must match the Lambda runtime. `build.sh`
> installs inside a `linux/amd64` Node container so the correct
> `@img/sharp-linux-x64` binary is included — this works regardless of your host
> OS/arch (installing on macOS does NOT reliably fetch the Linux build). For a
> Graviton (arm64) function, use `--platform linux/arm64` + `--architectures arm64`.

## Create / update the function (CLI)

```bash
# First time
aws lambda create-function \
  --function-name cloud-image-thumbnailer \
  --runtime nodejs20.x \
  --handler index.handler \
  --architectures x86_64 \
  --timeout 30 --memory-size 512 \
  --role arn:aws:iam::<ACCOUNT_ID>:role/cloud-image-lambda-role \
  --zip-file fileb://function.zip

# Later updates
aws lambda update-function-code \
  --function-name cloud-image-thumbnailer \
  --zip-file fileb://function.zip
```

Wiring the S3 trigger and IAM role is covered in [../infra/aws-setup.md](../infra/aws-setup.md).

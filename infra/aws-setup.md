# AWS deployment guide

Step-by-step deployment of **Cloud Image Studio** to AWS. Each section is tagged
with the required concept it demonstrates:

- 🖥️ **VM** (EC2) · 🗄️ **Storage** (S3) · 📦 **Containers** (Docker/ECR) · ⚙️ **Cloud compute** (Lambda)

Everything here fits inside the **AWS Free Tier**. Remember to run the
[teardown](#9-teardown-avoid-charges) at the end.

---

## 0. Prerequisites

- An AWS account + the **AWS CLI v2** configured (`aws configure`).
- **Docker** installed locally.
- Pick a region and set shell variables you'll reuse:

```bash
export AWS_REGION=us-east-1
export ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export ECR_REGISTRY=$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com
# Bucket names are global — add a unique suffix:
export S3_BUCKET=cloud-project-media-$ACCOUNT_ID
echo "Bucket=$S3_BUCKET  Registry=$ECR_REGISTRY"
```

---

## 1. 🗄️ Create the S3 bucket (cloud storage)

```bash
aws s3api create-bucket \
  --bucket "$S3_BUCKET" \
  --region "$AWS_REGION" \
  $( [ "$AWS_REGION" != "us-east-1" ] && echo --create-bucket-configuration LocationConstraint=$AWS_REGION )

# Keep the bucket private (the app uses presigned URLs / API streaming).
aws s3api put-public-access-block --bucket "$S3_BUCKET" \
  --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
```

The bucket uses three prefixes: `uploads/`, `processed/`, `thumbnails/`. They are
created automatically the first time objects are written.

---

## 2. 📦 Build & push container images to ECR (containerization)

```bash
# Create two repositories
aws ecr create-repository --repository-name cloud-image-backend  --region "$AWS_REGION"
aws ecr create-repository --repository-name cloud-image-frontend --region "$AWS_REGION"

# Authenticate Docker to ECR
aws ecr get-login-password --region "$AWS_REGION" \
  | docker login --username AWS --password-stdin "$ECR_REGISTRY"

# Build (use linux/amd64 so the images run on a standard EC2 instance,
# even if you build on an Apple-Silicon Mac)
docker build --platform linux/amd64 -t $ECR_REGISTRY/cloud-image-backend:latest  ./backend
docker build --platform linux/amd64 -t $ECR_REGISTRY/cloud-image-frontend:latest ./frontend

# Push
docker push $ECR_REGISTRY/cloud-image-backend:latest
docker push $ECR_REGISTRY/cloud-image-frontend:latest
```

---

## 3. IAM role so EC2 can use S3 (no access keys on the box)

```bash
# Trust policy: allow EC2 to assume the role
cat > /tmp/ec2-trust.json <<'JSON'
{ "Version": "2012-10-17", "Statement": [
  { "Effect": "Allow", "Principal": { "Service": "ec2.amazonaws.com" }, "Action": "sts:AssumeRole" } ] }
JSON

aws iam create-role --role-name cloud-image-ec2-role \
  --assume-role-policy-document file:///tmp/ec2-trust.json

# Permission policy: read/write only this bucket
cat > /tmp/s3-policy.json <<JSON
{ "Version": "2012-10-17", "Statement": [
  { "Effect": "Allow",
    "Action": ["s3:GetObject","s3:PutObject","s3:DeleteObject","s3:ListBucket"],
    "Resource": ["arn:aws:s3:::$S3_BUCKET","arn:aws:s3:::$S3_BUCKET/*"] } ] }
JSON

aws iam put-role-policy --role-name cloud-image-ec2-role \
  --policy-name s3-access --policy-document file:///tmp/s3-policy.json

# Also let the instance pull from ECR
aws iam attach-role-policy --role-name cloud-image-ec2-role \
  --policy-arn arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryReadOnly

# Wrap the role in an instance profile
aws iam create-instance-profile --instance-profile-name cloud-image-ec2-profile
aws iam add-role-to-instance-profile \
  --instance-profile-name cloud-image-ec2-profile --role-name cloud-image-ec2-role
```

---

## 4. 🖥️ Launch the EC2 instance (virtual machine)

Create a security group (open 80 for the app, 22 for SSH):

```bash
export SG_ID=$(aws ec2 create-security-group \
  --group-name cloud-image-sg --description "Cloud Image Studio" \
  --query GroupId --output text)

aws ec2 authorize-security-group-ingress --group-id $SG_ID --protocol tcp --port 80 --cidr 0.0.0.0/0
aws ec2 authorize-security-group-ingress --group-id $SG_ID --protocol tcp --port 22 --cidr 0.0.0.0/0
```

User-data script: installs Docker + Compose, logs in to ECR, pulls and runs the
two containers.

```bash
cat > /tmp/userdata.sh <<EOF
#!/bin/bash
dnf update -y
dnf install -y docker
systemctl enable --now docker
# Docker Compose v2 plugin
mkdir -p /usr/local/lib/docker/cli-plugins
curl -SL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

mkdir -p /opt/app && cd /opt/app
cat > .env <<ENV
ECR_REGISTRY=$ECR_REGISTRY
AWS_REGION=$AWS_REGION
S3_BUCKET=$S3_BUCKET
JWT_SECRET=$(openssl rand -hex 32)
MONGO_URI=mongodb://mongo:27017/cloudstudio
ENV

aws ecr get-login-password --region $AWS_REGION | docker login --username AWS --password-stdin $ECR_REGISTRY
EOF

# Append the compose file the box should run, then start it
cat infra/docker-compose.prod.yml >> /tmp/compose-append.yml
EOF

# (the compose file is uploaded separately below)
```

Get the latest Amazon Linux 2023 AMI and launch (free-tier `t2.micro`/`t3.micro`):

```bash
export AMI_ID=$(aws ssm get-parameters \
  --names /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 \
  --query 'Parameters[0].Value' --output text)

aws ec2 run-instances \
  --image-id $AMI_ID --instance-type t3.micro \
  --iam-instance-profile Name=cloud-image-ec2-profile \
  --security-group-ids $SG_ID \
  --user-data file:///tmp/userdata.sh \
  --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=cloud-image-studio}]' \
  --query 'Instances[0].InstanceId' --output text
```

> **Simplest reliable path:** SSH into the instance after it boots and run the
> deployment by hand — it's easier to debug than user-data for a school project:
>
> ```bash
> # on the EC2 box (after: dnf install -y docker && systemctl enable --now docker
> # and installing the compose plugin as above)
> # 1) copy infra/docker-compose.prod.yml to the box (scp) into /opt/app/docker-compose.yml
> # 2) create /opt/app/.env with ECR_REGISTRY / AWS_REGION / S3_BUCKET / JWT_SECRET / MONGO_URI
> aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <registry>
> cd /opt/app && docker compose up -d
> ```

Open `http://<EC2-public-IP>/` — the app is live. ✅

This single instance is the **virtual machine**; the **containers** (frontend,
backend, MongoDB) run on it; they read/write **S3**. Three of the four concepts
demonstrated.

### Database (MongoDB)

The app stores **users and image metadata** in MongoDB. You have two options —
the prod compose file uses option A by default:

- **A · Container on the EC2 host (default).** `infra/docker-compose.prod.yml`
  includes a `mongo:7` service with a persistent volume, and `MONGO_URI` points
  at `mongodb://mongo:27017/cloudstudio`. Nothing extra to set up — and it keeps
  the database literally on AWS.
- **B · MongoDB Atlas (managed, free M0).** Create a free cluster (you can pick
  **AWS** as the provider/region), add a database user, allow your EC2 IP, then
  remove the `mongo` service from the compose file and set `MONGO_URI` to the
  Atlas SRV string (`mongodb+srv://user:pass@cluster.xxxx.mongodb.net/cloudstudio`).

Always set a strong `JWT_SECRET` (the compose `.env` above generates one with
`openssl rand -hex 32`).

---

## 5. ⚙️ IAM role for the Lambda

```bash
cat > /tmp/lambda-trust.json <<'JSON'
{ "Version": "2012-10-17", "Statement": [
  { "Effect": "Allow", "Principal": { "Service": "lambda.amazonaws.com" }, "Action": "sts:AssumeRole" } ] }
JSON

aws iam create-role --role-name cloud-image-lambda-role \
  --assume-role-policy-document file:///tmp/lambda-trust.json

# CloudWatch Logs
aws iam attach-role-policy --role-name cloud-image-lambda-role \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole

# Same bucket-scoped S3 policy as the EC2 role
aws iam put-role-policy --role-name cloud-image-lambda-role \
  --policy-name s3-access --policy-document file:///tmp/s3-policy.json
```

---

## 6. ⚙️ Build, deploy, and trigger the Lambda (serverless compute)

```bash
cd lambda
./build.sh          # creates function.zip with Linux sharp binaries (uses Docker)

aws lambda create-function \
  --function-name cloud-image-thumbnailer \
  --runtime nodejs20.x --handler index.handler \
  --architectures x86_64 --timeout 30 --memory-size 512 \
  --role arn:aws:iam::$ACCOUNT_ID:role/cloud-image-lambda-role \
  --zip-file fileb://function.zip \
  --region $AWS_REGION
cd ..
```

> The zip with sharp's native libs is ~18 MB. If a direct `--zip-file` upload
> ever times out, upload via S3 instead and point the function at it:
>
> ```bash
> aws s3 cp lambda/function.zip s3://$S3_BUCKET/lambda-artifacts/function.zip
> aws lambda update-function-code --function-name cloud-image-thumbnailer \
>   --s3-bucket $S3_BUCKET --s3-key lambda-artifacts/function.zip
> ```

Allow S3 to invoke it, then add the bucket notification for `uploads/`:

```bash
aws lambda add-permission \
  --function-name cloud-image-thumbnailer \
  --statement-id s3invoke --action lambda:InvokeFunction \
  --principal s3.amazonaws.com \
  --source-arn arn:aws:s3:::$S3_BUCKET \
  --source-account $ACCOUNT_ID

export FN_ARN=$(aws lambda get-function --function-name cloud-image-thumbnailer \
  --query 'Configuration.FunctionArn' --output text)

cat > /tmp/notify.json <<JSON
{ "LambdaFunctionConfigurations": [
  { "LambdaFunctionArn": "$FN_ARN",
    "Events": ["s3:ObjectCreated:*"],
    "Filter": { "Key": { "FilterRules": [ { "Name": "prefix", "Value": "uploads/" } ] } } } ] }
JSON

aws s3api put-bucket-notification-configuration \
  --bucket $S3_BUCKET --notification-configuration file:///tmp/notify.json
```

Now every upload triggers the Lambda, which writes a thumbnail to `thumbnails/`.
That's the **fourth concept** — serverless cloud computing.

---

## 7. Test end-to-end

1. Open `http://<EC2-public-IP>/`, **register an account** and sign in.
2. Upload an image.
3. Apply an operation (e.g. resize + grayscale + watermark) → result is saved to
   `processed/` and shown in the UI.
4. Confirm all three prefixes filled in (note the per-user sub-folders):

```bash
aws s3 ls s3://$S3_BUCKET/uploads/
aws s3 ls s3://$S3_BUCKET/processed/
aws s3 ls s3://$S3_BUCKET/thumbnails/   # written by the Lambda
```

4. Check the Lambda ran:

```bash
aws logs tail /aws/lambda/cloud-image-thumbnailer --since 10m --region $AWS_REGION
```

---

## 8. Concept checklist (for the report)

| Concept | Evidence to show the professor |
|---|---|
| 🖥️ Virtual machine | EC2 instance in the console; app reachable at its public IP |
| 🗄️ Cloud storage | S3 bucket with `uploads/`, `processed/`, `thumbnails/` populated |
| 📦 Containerization | ECR repositories; `docker compose ps` on the instance showing frontend + backend + mongo containers |
| ⚙️ Cloud computing | Lambda function + its CloudWatch logs; thumbnails appearing automatically |
| ➕ Persistence (bonus) | MongoDB holding users + per-user image metadata (container on EC2 or Atlas) |

---

## 9. Teardown (avoid charges)

```bash
# EC2
aws ec2 terminate-instances --instance-ids <INSTANCE_ID>
# Elastic IP — release after the instance is gone (an unattached EIP is billed)
aws ec2 release-address --allocation-id <EIP_ALLOCATION_ID>
# Lambda + notification
aws lambda delete-function --function-name cloud-image-thumbnailer
# Empty + delete bucket
aws s3 rm s3://$S3_BUCKET --recursive && aws s3api delete-bucket --bucket $S3_BUCKET
# ECR
aws ecr delete-repository --repository-name cloud-image-backend  --force
aws ecr delete-repository --repository-name cloud-image-frontend --force
# IAM (detach/delete policies first if needed)
aws iam remove-role-from-instance-profile --instance-profile-name cloud-image-ec2-profile --role-name cloud-image-ec2-role
aws iam delete-instance-profile --instance-profile-name cloud-image-ec2-profile
```

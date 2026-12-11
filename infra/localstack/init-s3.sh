#!/bin/sh
set -eu

if ! awslocal s3api head-bucket --bucket "$AWS_BUCKET" >/dev/null 2>&1; then
    awslocal s3api create-bucket \
        --bucket "$AWS_BUCKET" \
        --create-bucket-configuration "LocationConstraint=$AWS_DEFAULT_REGION"
fi

awslocal s3api put-bucket-cors --bucket "$AWS_BUCKET" --cors-configuration '{
    "CORSRules": [{
        "AllowedMethods": ["GET"],
        "AllowedOrigins": ["http://localhost:4200", "https://localhost", "capacitor://localhost"]
    }]
}'

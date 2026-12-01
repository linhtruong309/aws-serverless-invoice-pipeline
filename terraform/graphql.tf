# ---------------------------------------------------------------- review API (GraphQL, TypeScript)
# Apollo Server on Lambda behind the same HTTP API as the .NET query API, at POST /graphql.
# Anyone can read; approving or correcting an invoice needs the reviewer key.
# Build first: (cd graphql && npm ci && npm run build)

data "archive_file" "graphql" {
  type        = "zip"
  source_dir  = "${path.module}/../graphql/dist"
  output_path = "${path.module}/build/graphql.zip"
}

resource "aws_cloudwatch_log_group" "graphql" {
  name              = "/aws/lambda/${var.name_prefix}-graphql"
  retention_in_days = 7
}

resource "aws_iam_role" "graphql" {
  name               = "${var.name_prefix}-graphql-role"
  assume_role_policy = data.aws_iam_policy_document.assume.json
}

# Least privilege: read invoices, write a review back with UpdateItem (never PutItem or
# DeleteItem), and sign short-lived links to the uploaded PDFs
data "aws_iam_policy_document" "graphql" {
  statement {
    actions   = ["dynamodb:GetItem", "dynamodb:Scan", "dynamodb:UpdateItem"]
    resources = [aws_dynamodb_table.invoices.arn]
  }
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.input.arn}/*"]
  }
}

resource "aws_iam_role_policy" "graphql" {
  name   = "review"
  role   = aws_iam_role.graphql.id
  policy = data.aws_iam_policy_document.graphql.json
}

resource "aws_iam_role_policy_attachment" "graphql_logs" {
  role       = aws_iam_role.graphql.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_lambda_function" "graphql" {
  function_name    = "${var.name_prefix}-graphql"
  role             = aws_iam_role.graphql.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  architectures    = ["arm64"]
  memory_size      = 512
  timeout          = 15
  filename         = data.archive_file.graphql.output_path
  source_code_hash = data.archive_file.graphql.output_base64sha256

  environment {
    # An empty REVIEWER_KEY means nobody can review. Demo-grade: a real deployment would sign
    # reviewers in (Cognito / JWT authorizer) and keep secrets in Secrets Manager, not an env var.
    variables = {
      TABLE_NAME   = aws_dynamodb_table.invoices.name
      REVIEWER_KEY = var.reviewer_key
    }
  }

  depends_on = [
    aws_cloudwatch_log_group.graphql,
    aws_iam_role_policy_attachment.graphql_logs,
  ]
}

resource "aws_apigatewayv2_integration" "graphql" {
  api_id                 = aws_apigatewayv2_api.api.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.graphql.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "graphql" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "POST /graphql"
  target    = "integrations/${aws_apigatewayv2_integration.graphql.id}"
}

resource "aws_lambda_permission" "graphql" {
  statement_id  = "AllowHttpApiInvokeGraphql"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.graphql.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.api.execution_arn}/*/*"
}

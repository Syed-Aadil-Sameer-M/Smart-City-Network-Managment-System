pipeline {
  agent any

  options {
    timestamps()
    disableConcurrentBuilds()
  }

  stages {
    stage('Prepare CI secret') {
      steps {
        script {
          env.SCNMS_NETWORK_NAME = "scnms-ci-${env.BUILD_NUMBER}"
          env.MONGO_VOLUME_NAME = "scnms-ci-mongo-${env.BUILD_NUMBER}"
          env.JWT_SECRET = sh(
            script: "node -e \"process.stdout.write(require('crypto').randomBytes(32).toString('hex'))\"",
            returnStdout: true
          ).trim()
        }
      }
    }

    stage('Terraform validation') {
      steps {
        sh 'terraform -chdir=terraform fmt -check -recursive'
        sh 'terraform -chdir=terraform init -backend=false -input=false'
        sh 'terraform -chdir=terraform validate'
      }
    }

    stage('Frontend checks') {
      steps {
        sh 'npm ci --legacy-peer-deps'
        sh 'npm run lint'
        sh 'npm run typecheck'
        sh 'npm run build'
      }
    }

    stage('Backend install') {
      steps {
        sh 'npm ci --prefix server'
      }
    }

    stage('Provision MongoDB for tests') {
      steps {
        sh 'terraform -chdir=terraform apply -input=false -auto-approve -var="network_name=${SCNMS_NETWORK_NAME}" -var="mongo_volume_name=${MONGO_VOLUME_NAME}"'
        sh 'docker compose -p "scnms-ci-${BUILD_NUMBER}" up -d --wait mongodb'
      }
    }

    stage('Backend tests') {
      steps {
        sh 'npm --prefix server test'
      }
    }

    stage('Build Docker images') {
      steps {
        sh 'docker build -t "scnms-web:ci-${BUILD_NUMBER}" .'
        sh 'docker build -t "scnms-server:ci-${BUILD_NUMBER}" ./server'
      }
    }
  }

  post {
    always {
      sh 'docker compose -p "scnms-ci-${BUILD_NUMBER}" down --remove-orphans || true'
      sh 'terraform -chdir=terraform destroy -input=false -auto-approve -var="network_name=${SCNMS_NETWORK_NAME}" -var="mongo_volume_name=${MONGO_VOLUME_NAME}" || true'
      sh 'docker image rm "scnms-web:ci-${BUILD_NUMBER}" "scnms-server:ci-${BUILD_NUMBER}" || true'
    }
  }
}

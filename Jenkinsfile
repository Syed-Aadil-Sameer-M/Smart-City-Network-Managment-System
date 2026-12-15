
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
          env.MONGO_PORT = "27018"
          env.MONGODB_URI = "mongodb://127.0.0.1:${env.MONGO_PORT}/scnms"

          env.JWT_SECRET = bat(
            script: 'node -e "process.stdout.write(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
            returnStdout: true
          ).trim()
        }
      }
    }

    stage('Terraform validation') {
      steps {
        bat 'terraform -chdir=terraform fmt -check -recursive'
        bat 'terraform -chdir=terraform init -backend=false -input=false'
        bat 'terraform -chdir=terraform validate'
      }
    }

    stage('Frontend checks') {
      steps {
        bat 'npm ci --legacy-peer-deps'
        bat 'npm run lint'
        bat 'npm run typecheck'
        bat 'npm run build'
      }
    }

    stage('Backend install') {
      steps {
        bat 'npm ci --prefix server'
      }
    }

    
stage('Provision MongoDB for tests') {
  steps {
    bat 'terraform -chdir=terraform apply -input=false -auto-approve -var="network_name=%SCNMS_NETWORK_NAME%" -var="mongo_volume_name=%MONGO_VOLUME_NAME%"'

    withEnv(['MONGO_PORT=27018']) {
      bat 'docker compose -p "scnms-ci-%BUILD_NUMBER%" config'
      bat 'docker compose -p "scnms-ci-%BUILD_NUMBER%" up -d --wait mongodb'
    }
  }
}


    stage('Backend tests') {
      steps {
        bat 'npm --prefix server test'
      }
    }

    stage('Build Docker images') {
      steps {
        bat 'docker build -t "scnms-web:ci-%BUILD_NUMBER%" .'
        bat 'docker build -t "scnms-server:ci-%BUILD_NUMBER%" ./server'
      }
    }
  }

  post {
    always {
      bat(returnStatus: true, script: 'docker compose -p "scnms-ci-%BUILD_NUMBER%" down --remove-orphans')

      bat(returnStatus: true, script: 'terraform -chdir=terraform destroy -input=false -auto-approve -var="network_name=%SCNMS_NETWORK_NAME%" -var="mongo_volume_name=%MONGO_VOLUME_NAME%"')

      bat(returnStatus: true, script: 'docker image rm "scnms-web:ci-%BUILD_NUMBER%" "scnms-server:ci-%BUILD_NUMBER%"')
    }
  }
}

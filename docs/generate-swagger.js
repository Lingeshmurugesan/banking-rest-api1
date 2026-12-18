import fs from 'node:fs';
import swaggerAutogen from 'swagger-autogen';
import YAML from 'yamljs';

const doc = {
  info: { title: 'Banking REST API', version: '1.0.0', description: 'Banking API Documentation' },
  servers: [{ url: 'http://localhost:3000' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer' }
    }
  },
  security: [{ bearerAuth: [] }]
};

const tempJson = './docs/openapi.json';
const outputYaml = './docs/openapi.yaml';

swaggerAutogen({ openapi: '3.0.0' })(tempJson, ['./src/app.js'], doc).then(() => {
  const spec = JSON.parse(fs.readFileSync(tempJson, 'utf8'));

  // 1. Remove all Swagger 2.0 legacy root keys
  delete spec.host;
  delete spec.basePath;
  delete spec.schemes;
  delete spec.consumes;
  delete spec.produces;
  delete spec.definitions;

  if (spec.paths) {
    delete spec.paths.false;

    for (const pathObj of Object.values(spec.paths)) {
      for (const methodObj of Object.values(pathObj)) {
        if (!methodObj || typeof methodObj !== 'object') continue;

        // 2. Remove empty descriptions (null values fail OpenAPI 3.0 validation)
        if (!methodObj.description) delete methodObj.description;

        // 3. Convert Swagger 2.0 parameters to OpenAPI 3.0 format
        if (Array.isArray(methodObj.parameters)) {
          const cleanParams = [];
          for (const param of methodObj.parameters) {
            if (param.in === 'body') {
              methodObj.requestBody = {
                required: true,
                content: {
                  'application/json': {
                    schema: param.schema || { type: 'object' }
                  }
                }
              };
            } else {
              if (param.type && !param.schema) {
                param.schema = { type: param.type };
                delete param.type;
              }
              cleanParams.push(param);
            }
          }
          methodObj.parameters = cleanParams;
        }

        // 4. Ensure every endpoint has at least one valid response
        if (!methodObj.responses || Object.keys(methodObj.responses).length === 0) {
          methodObj.responses = { '200': { description: 'Successful response' } };
        }
      }
    }
  }

  fs.writeFileSync(outputYaml, YAML.stringify(spec, 10));
  fs.unlinkSync(tempJson);
  console.log('Generated valid OpenAPI 3.0 docs/openapi.yaml!');
});

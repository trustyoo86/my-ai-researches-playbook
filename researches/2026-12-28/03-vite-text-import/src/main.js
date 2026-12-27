import prompt from './prompt.txt' with { type: 'text' }
import * as config from './config.json' with { type: 'json' }

export default { prompt, configExports: Object.keys(config).sort() }

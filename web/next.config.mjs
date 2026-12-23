export default {devIndicators:false,async rewrites(){return [{source:'/api/:path*',destination:(process.env.API || 'http://127.0.0.1:8123')+'/:path*'}]}}

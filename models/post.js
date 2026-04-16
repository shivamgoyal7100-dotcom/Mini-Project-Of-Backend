const mongoose = require ('mongoose');

const postSchema = mongoose.Schema({
  user : {
    type: mongoose.Schema.Types.ObjectId , ref: "user"
  },
  date : {
     type : Date , 
     default : Date.now
  },
   content : String ,
   image: {
     type: String,
     default: ""
   },
   video: {
     type: String,
     default: ""
   },
   mediaType: {
     type: String,
     enum: ["none", "image", "video"],
     default: "none"
   },
   likes : [{
    type: mongoose.Schema.Types.ObjectId, ref: "user"}
  ]
});

module.exports = mongoose.model('post', postSchema);

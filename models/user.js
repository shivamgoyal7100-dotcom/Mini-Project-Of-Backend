const mongoose = require ('mongoose');

mongoose.connect ("mongodb://127.0.0.1:27017/socialhub");

const userSchema = mongoose.Schema({
  username: String,
  name: String,
  age: Number,
  email: String,
  password: String,
  bio: { type: String, default: "" },
  avatar: { type: String, default: "" },
  posts: [{
    type: mongoose.Schema.Types.ObjectId,ref: "post"}],
  followers: [{
    type: mongoose.Schema.Types.ObjectId, ref: "user"
  }],
  following: [{
    type: mongoose.Schema.Types.ObjectId, ref: "user"
  }]
})

module.exports = mongoose.model('user', userSchema);
